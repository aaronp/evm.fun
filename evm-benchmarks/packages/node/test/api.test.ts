import { describe, expect, test } from 'bun:test'
import { decodeFunctionData, encodeFunctionResult, getAddress, parseAbi, type Abi, type Address, type Hex } from 'viem'
import { HttpApi } from '@evmb/contracts'
import { ApiError, MAX_ROUTES, defaultMapping, encodeArgs, mappingText, matchRoute, parseAbiValue, parseMapping, serveApi, toJson, type ApiFunction, type ApiReader, type Mapping } from '../src/api'

const kvAbi = parseAbi([
  'function set(string key, string value)',
  'function get(string key) view returns (string)',
  'function keys() view returns (string[])',
  'function writers() view returns (address[])',
  'function addWriter(address who)',
])
const get = kvAbi[1] as ApiFunction
const keys = kvAbi[2] as ApiFunction

// the spec's example, with `keys` added to `functions` (the spec's example routes `keys` without listing it)
const example = JSON.stringify({
  version: 1,
  functions: [
    { type: 'function', name: 'get', stateMutability: 'view', inputs: [{ name: 'key', type: 'string' }], outputs: [{ name: '', type: 'string' }] },
    keys,
  ],
  routes: [{ path: 'values/:key', fn: 'get' }, { path: 'keys', fn: 'keys' }],
})
const withRoutes = (routes: unknown, functions: unknown[] = [get, keys], version = 1) => JSON.stringify({ version, functions, routes })

describe('parseMapping', () => {
  test('accepts the spec example', () => {
    const m = parseMapping(example)
    expect(m.routes).toEqual([{ path: 'values/:key', fn: 'get' }, { path: 'keys', fn: 'keys' }])
    expect(m.functions.map((f) => f.name)).toEqual(['get', 'keys'])
  })
  test('refuses bad mappings with a reason', () => {
    expect(() => parseMapping(withRoutes([], [get], 2))).toThrow('version must be 1')
    const many = Array.from({ length: MAX_ROUTES + 1 }, (_, i) => ({ path: `k${i}`, fn: 'keys' }))
    expect(() => parseMapping(withRoutes(many))).toThrow('over 64 routes')
    const big = example + ' '.repeat(8193 - example.length)
    expect(new TextEncoder().encode(big).length).toBe(8193)
    expect(() => parseMapping(big)).toThrow('routes are over 8 KiB')
    expect(() => parseMapping(example + ' '.repeat(8192 - example.length))).not.toThrow()
    expect(() => parseMapping(withRoutes([{ path: 'keys', fn: 'keys' }, { path: 'keys', fn: 'keys' }]))).toThrow('duplicate path keys')
    expect(() => parseMapping(withRoutes([{ path: 'x', fn: 'nope' }]))).toThrow('x: no function nope')
    expect(() => parseMapping(withRoutes([{ path: 'values/:name', fn: 'get' }]))).toThrow('values/:name: get has no input name')
    expect(() => parseMapping(withRoutes([{ path: 'set', fn: 'set' }], [kvAbi[0]]))).toThrow('set isn\'t view or pure')
    expect(() => parseMapping(withRoutes([{ path: 'a b', fn: 'keys' }]))).toThrow('a b: bad segment "a b"')
    expect(() => parseMapping('{')).toThrow('not JSON')
  })
})

test('defaultMapping: every view/pure fn at its name', () => {
  const m = defaultMapping(kvAbi as Abi)
  expect(m.routes.map((r) => r.path)).toEqual(['get', 'keys', 'writers'])
  expect(m.functions.map((f) => f.name)).toEqual(['get', 'keys', 'writers'])
  expect(parseMapping(mappingText(m))).toEqual(m)
  expect(mappingText(m)).toBe(JSON.stringify(m, null, 2))
})

test('matchRoute decodes %XX segments', () => {
  const m = parseMapping(example)
  expect(matchRoute(m, 'values/hello%20world')).toEqual({ fn: m.functions[0]!, params: { key: 'hello world' } })
  expect(matchRoute(m, 'values/caf%C3%A9')!.params).toEqual({ key: 'café' })
  expect(matchRoute(m, 'keys')).toEqual({ fn: keys, params: {} })
  expect(matchRoute(m, 'values')).toBeUndefined()
  expect(matchRoute(m, 'values/%E0%A4%A')).toBeUndefined()
})

describe('encodeArgs', () => {
  test('from the path and the query', () => {
    expect(encodeArgs(get, { key: 'a' }, new URLSearchParams('key=b'))).toEqual(['a'])
    expect(encodeArgs(get, {}, new URLSearchParams('key=b'))).toEqual(['b'])
  })
  test('missing → 400 bad key: missing', () => {
    let e: unknown
    try { encodeArgs(get, {}, new URLSearchParams()) } catch (x) { e = x }
    expect(e).toBeInstanceOf(ApiError)
    expect(e).toMatchObject({ status: 400, message: 'bad key: missing' })
  })
  test('uint256 above 2^53 is exact; bad bool is 400', () => {
    const fn = parseAbi(['function f(uint256 n, bool b) view returns (uint256)'])[0] as ApiFunction
    expect(encodeArgs(fn, {}, new URLSearchParams('n=123456789012345678901234567890&b=true'))).toEqual([123456789012345678901234567890n, true])
    expect(() => encodeArgs(fn, {}, new URLSearchParams('n=1&b=yes'))).toThrow('bad b: expected bool')
  })
  test('parseAbiValue matches the AbiForm parser', () => {
    expect(parseAbiValue({ name: 'x', type: 'uint256[]' }, '[1234567890123456789]')).toEqual([1234567890123456789n])
    expect(() => parseAbiValue({ name: 'n', type: 'uint8' }, '256')).toThrow()
    expect(() => parseAbiValue({ name: 'n', type: 'uint256' }, 'abc')).toThrow('expected uint256')
  })
})

describe('toJson', () => {
  const fn = (sig: string) => parseAbi([sig])[0] as ApiFunction
  test('values, structs and several outputs', () => {
    expect(toJson(get, 'hi')).toBe('hi')
    expect(toJson(fn('function f() view returns (uint256)'), 2n ** 70n)).toBe('1180591620717411303424')
    const h = `0x${'ab'.repeat(32)}`
    expect(toJson(fn('function f() view returns (bytes32)'), h)).toBe(h)
    const s = fn('function f() view returns ((uint256 n, string s, bytes b) x)')
    expect(toJson(s, { n: 1n, s: 'a', b: '0x01' })).toEqual({ n: '1', s: 'a', b: '0x01' })
    expect(toJson(fn('function f() view returns (uint256, string)'), [1n, 'a'])).toEqual(['1', 'a'])
    expect(toJson(fn('function f() view returns (uint256 n, string s)'), [1n, 'a'])).toEqual({ n: '1', s: 'a' })
    expect(toJson(fn('function f() view returns (uint256[])'), [1n, 2n])).toEqual(['1', '2'])
  })
})

describe('serveApi', () => {
  const me = '0x0000000000000000000000000000000000000011' as Address
  const API = '0x00000000000000000000000000000000000000a1' as Address
  const KV = getAddress('0x00000000000000000000000000000000000000b1')
  const PLAIN = '0x00000000000000000000000000000000000000c1' as Address
  const EOA = '0x00000000000000000000000000000000000000c2' as Address
  const reader = (o: { callers?: Address[]; routes?: string } = {}) => {
    const seen: { to: Address; from: Address }[] = []
    const r: ApiReader = {
      async alias(name) { return ({ myapi: API, kv: PLAIN, eoa: EOA } as Record<string, Address>)[name] },
      async call(to, data, from) {
        seen.push({ to, from })
        if (to === EOA) return '0x'
        if (to === PLAIN) throw new ApiError(422, 'execution reverted')
        if (to === API) {
          const { functionName, args } = decodeFunctionData({ abi: HttpApi.abi, data })
          const result = functionName === 'canCall' ? (o.callers ?? [me]).includes(args![0] as Address)
            : functionName === 'target' ? KV : o.routes ?? example
          return encodeFunctionResult({ abi: HttpApi.abi, functionName, result } as never) as Hex
        }
        const { functionName, args } = decodeFunctionData({ abi: kvAbi, data })
        if (functionName === 'get') {
          if (args[0] === 'boom') throw new ApiError(422, 'no such key')
          return encodeFunctionResult({ abi: kvAbi, functionName: 'get', result: `v:${args[0]}` })
        }
        return encodeFunctionResult({ abi: kvAbi, functionName: 'keys', result: ['a', 'b'] })
      },
    }
    return { r, seen }
  }
  const q = new URLSearchParams()
  test('errors', async () => {
    expect(await serveApi(reader().r, me, 'nope', 'keys', q)).toEqual({ status: 404, body: { error: 'no such API' } })
    expect(await serveApi(reader().r, me, 'kv', 'keys', q)).toEqual({ status: 404, body: { error: 'kv isn\'t an API' } })
    expect(await serveApi(reader().r, me, 'eoa', 'keys', q)).toEqual({ status: 404, body: { error: 'eoa isn\'t an API' } })
    expect(await serveApi(reader({ callers: [] }).r, me, 'myapi', 'keys', q)).toEqual({ status: 403, body: { error: 'not a caller of myapi' } })
    expect(await serveApi(reader().r, me, 'myapi', 'nowhere', q)).toEqual({ status: 404, body: { error: 'no such route' } })
    expect(await serveApi(reader().r, me, 'myapi', 'values/boom', q)).toEqual({ status: 422, body: { error: 'no such key' } })
    expect(await serveApi(reader({ routes: '{' }).r, me, 'myapi', 'keys', q)).toEqual({ status: 500, body: { error: 'bad routes' } })
  })
  test('200 with the result, read as the signer', async () => {
    const { r, seen } = reader()
    expect(await serveApi(r, me, 'myapi', 'values/hello%20world', q)).toEqual({ status: 200, body: { result: 'v:hello world' } })
    expect(await serveApi(r, me, 'myapi', 'keys', q)).toEqual({ status: 200, body: { result: ['a', 'b'] } })
    expect(seen.filter((s) => s.to === KV).length).toBe(2)
    expect(seen.every((s) => s.from === me)).toBe(true)
  })
})
