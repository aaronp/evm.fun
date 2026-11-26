// HTTP APIs over contracts: route mappings (validated the same in the app and the worker) and serving one GET.
import { decodeFunctionResult, encodeAbiParameters, encodeFunctionData, type Abi, type AbiFunction, type AbiParameter, type Address, type Hex } from 'viem'
import { HttpApi } from '@evmb/contracts'

export type ApiFunction = AbiFunction // view/pure only
export type Mapping = { version: 1; functions: ApiFunction[]; routes: { path: string; fn: string }[] }
export const MAX_ROUTES = 64, MAX_ROUTES_BYTES = 8 * 1024

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

// JSON with its integers kept exact as bigint: each bare integer token (not inside a string) is tagged before parsing
const INT = '\u0000int:'
const parseJson = (v: string): unknown =>
  JSON.parse(v.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (t) => (/^-?\d+$/.test(t) ? `"\\u0000int:${t}"` : t)),
    // a non-integer number throws here, as BigInt(1.5) does
    (_, x) => (typeof x === 'string' && x.startsWith(INT) ? BigInt(x.slice(INT.length)) : typeof x === 'number' ? BigInt(x) : x))

/** One text value → its viem-typed value (bigint ints, bool, JSON for arrays and tuples); throws Error with the reason. */
export function parseAbiValue(p: AbiParameter, text: string): unknown {
  const v = text.trim()
  const bad = new Error(`expected ${p.type}`)
  let a: unknown = v
  if (/^u?int\d*$/.test(p.type)) {
    if (!/^-?\d+$/.test(v)) throw bad
    a = BigInt(v)
  } else if (p.type === 'bool') {
    if (v !== 'true' && v !== 'false') throw bad
    a = v === 'true'
  } else if (p.type.endsWith(']') || p.type === 'tuple') {
    try { a = parseJson(v) } catch { throw bad }
  } else if (p.type === 'string') {
    a = text
  }
  // viem checks the rest: ranges, addresses, bytes sizes, array element types
  try { encodeAbiParameters([p], [a]) } catch (e) { throw new Error((e as { shortMessage?: string }).shortMessage ?? String(e)) }
  return a
}

const SEGMENT = /^(?:[A-Za-z0-9_-]+|:[A-Za-z0-9_]+)$/
const isRead = (x: { type?: string; stateMutability?: string }) => x.type === 'function' && (x.stateMutability === 'view' || x.stateMutability === 'pure')
const paramsOf = (path: string) => path.split('/').filter((s) => s.startsWith(':')).map((s) => s.slice(1))
// overloads: the first of that name whose inputs cover the route's params
const fnFor = (m: Pick<Mapping, 'functions'>, r: { path: string; fn: string }) =>
  m.functions.find((f) => f.name === r.fn && paramsOf(r.path).every((p) => f.inputs.some((i) => i.name === p)))

/** Validates a mapping's text; throws Error with the reason. */
export function parseMapping(text: string): Mapping {
  if (new TextEncoder().encode(text).length > MAX_ROUTES_BYTES) throw new Error('routes are over 8 KiB')
  let m: Mapping
  try { m = JSON.parse(text) } catch (e) { throw new Error(`not JSON: ${(e as Error).message}`) }
  if (m?.version !== 1) throw new Error('version must be 1')
  if (!Array.isArray(m.functions) || !Array.isArray(m.routes)) throw new Error('functions and routes must be lists')
  for (const f of m.functions) {
    if (typeof f?.name !== 'string' || !Array.isArray(f.inputs) || !Array.isArray(f.outputs)) throw new Error('functions must be ABI function entries')
    if (!isRead(f)) throw new Error(`${f.name} isn't view or pure`)
  }
  if (m.routes.length > MAX_ROUTES) throw new Error(`over ${MAX_ROUTES} routes`)
  const seen = new Set<string>()
  for (const r of m.routes) {
    if (typeof r?.path !== 'string' || typeof r.fn !== 'string') throw new Error('each route needs a path and a fn')
    const bad = r.path.split('/').find((s) => !SEGMENT.test(s))
    if (bad !== undefined) throw new Error(`${r.path}: bad segment "${bad}"`)
    if (seen.has(r.path)) throw new Error(`duplicate path ${r.path}`)
    seen.add(r.path)
    if (!m.functions.some((f) => f.name === r.fn)) throw new Error(`${r.path}: no function ${r.fn}`)
    if (!fnFor(m, r)) {
      const ps = paramsOf(r.path)
      const lacking = ps.find((p) => !m.functions.some((f) => f.name === r.fn && f.inputs.some((i) => i.name === p))) ?? ps.join(', ')
      throw new Error(`${r.path}: ${r.fn} has no input ${lacking}`)
    }
  }
  return m
}

/** Every view/pure function at `path = <name>`, its inputs from the query (the first of each overloaded name). */
export function defaultMapping(abi: Abi): Mapping {
  const functions = abi.filter(isRead) as ApiFunction[]
  const names = [...new Set(functions.map((f) => f.name))].filter((n) => SEGMENT.test(n))
  return { version: 1, functions, routes: names.map((n) => ({ path: n, fn: n })) }
}

export const mappingText = (m: Mapping) => JSON.stringify(m, null, 2)

/** The route for a request path (its segments %XX-decoded), with its `:param` values. */
export function matchRoute(m: Mapping, path: string): { fn: ApiFunction; params: Record<string, string> } | undefined {
  let segs: string[]
  try { segs = path.split('/').filter(Boolean).map(decodeURIComponent) } catch { return undefined }
  for (const r of m.routes) {
    const want = r.path.split('/')
    if (want.length !== segs.length) continue
    const params: Record<string, string> = {}
    if (want.every((w, i) => (w.startsWith(':') ? ((params[w.slice(1)] = segs[i]!), true) : w === segs[i]))) return { fn: fnFor(m, r)!, params }
  }
}

/** The name an input goes by in a request: its ABI name, else `argument <n>` (1-based). */
export const inputName = (p: AbiParameter, i: number) => p.name || `argument ${i + 1}`

/** Args by input name: `:param` values first, then the query; throws ApiError(400, `bad <param>: <reason>`). */
export function encodeArgs(fn: ApiFunction, params: Record<string, string>, query: URLSearchParams): unknown[] {
  return fn.inputs.map((p, i) => {
    const name = inputName(p, i)
    const v = params[name] ?? query.get(name)
    if (v === null || v === undefined) throw new ApiError(400, `bad ${name}: missing`)
    try { return parseAbiValue(p, v) } catch (e) { throw new ApiError(400, `bad ${name}: ${(e as Error).message}`) }
  })
}

const named = (ps: readonly AbiParameter[]) => ps.length > 0 && ps.every((p) => p.name)
const json = (p: AbiParameter, v: unknown): unknown => {
  const arr = p.type.match(/^(.*)\[\d*\]$/)
  if (arr) return (v as unknown[]).map((x) => json({ ...p, type: arr[1]! } as AbiParameter, x))
  if (p.type === 'tuple') {
    const cs = (p as { components: readonly AbiParameter[] }).components
    return named(cs) ? Object.fromEntries(cs.map((c) => [c.name, json(c, (v as Record<string, unknown>)[c.name!])])) : cs.map((c, i) => json(c, (v as unknown[])[i]))
  }
  return typeof v === 'bigint' ? v.toString() : v
}

/** viem's decoded result → JSON: bigints as decimal strings, structs by names, one output as itself, several as object/array. */
export function toJson(fn: ApiFunction, decoded: unknown): unknown {
  const outs = fn.outputs
  if (outs.length === 0) return null
  if (outs.length === 1) return json(outs[0]!, decoded)
  const vs = decoded as unknown[]
  return named(outs) ? Object.fromEntries(outs.map((o, i) => [o.name, json(o, vs[i])])) : outs.map((o, i) => json(o, vs[i]))
}

/** `call` throws ApiError(422, <revert reason>) on a revert. */
export type ApiReader = { call(to: Address, data: Hex, from: Address): Promise<Hex>; alias(name: string): Promise<Address | undefined> }

/**
 * GET <api>/<path>?<query> for `signer`: resolve, check canCall, match the route, read the target as the signer. Anything
 * but an ApiError (an undecodable result, a node fault) is `500 can't read <api>: <its first line>`.
 */
export async function serveApi(r: ApiReader, signer: Address, api: string, path: string, query: URLSearchParams): Promise<{ status: number; body: unknown }> {
  try {
    const addr = await r.alias(api)
    if (!addr) throw new ApiError(404, 'no such API')
    const meta = async (functionName: 'canCall' | 'target' | 'routes', args: unknown[] = []) => {
      const notApi = new ApiError(404, `${api} isn't an API`)
      let data: Hex
      try { data = await r.call(addr, encodeFunctionData({ abi: HttpApi.abi, functionName, args }), signer) } catch (e) { throw e instanceof ApiError ? notApi : e }
      try { return decodeFunctionResult({ abi: HttpApi.abi, functionName, data }) } catch { throw notApi } // empty return: no such function
    }
    if (!(await meta('canCall', [signer]))) throw new ApiError(403, `not a caller of ${api}`)
    const target = (await meta('target')) as Address
    let m: Mapping
    try { m = parseMapping((await meta('routes')) as string) } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(500, 'bad routes') }
    const hit = matchRoute(m, path)
    if (!hit) throw new ApiError(404, 'no such route')
    const args = encodeArgs(hit.fn, hit.params, query)
    const data = await r.call(target, encodeFunctionData({ abi: [hit.fn], functionName: hit.fn.name, args }), signer)
    return { status: 200, body: { result: toJson(hit.fn, decodeFunctionResult({ abi: [hit.fn], functionName: hit.fn.name, data })) } }
  } catch (e) {
    if (e instanceof ApiError) return { status: e.status, body: { error: e.message } }
    const why = (e as { shortMessage?: string }).shortMessage ?? String((e as Error)?.message ?? e).split('\n')[0]
    return { status: 500, body: { error: `can't read ${api}: ${why}` } }
  }
}
