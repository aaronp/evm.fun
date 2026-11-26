import type { AbiParameter, Address } from 'viem'
import { defaultMapping, mappingText, parseRecipe, type ApiView, type ContractView } from '@evmb/workspace'
import { defaultName } from '../studio/catalogue'
import type { Resolved } from '../studio/resolve'

/** Is `c` the built-in HTTP API (recipe `builtin:http-api`)? */
export const isApi = (c: ContractView) => { const r = parseRecipe(c.recipe); return r?.kind === 'builtin' && r.id === 'http-api' }

/** `<contract>-api`, then `-2`, `-3` … among `taken`. */
export const apiName = (contract: string, taken: string[]) => defaultName(`${contract}-api`, taken)

/** The worker URL of API `api`'s `path` (with its query) on chain `chainId`. */
export const routeUrl = (origin: string, chainId: string, api: string, path: string) => `${origin.replace(/\/+$/, '')}/chains/${chainId}/api/${api}/${path}`

/** A route's request path: its `:param`s filled (encoded) from `values` by input name, the other inputs as the query. */
export function requestPath(path: string, inputs: readonly AbiParameter[], values: string[]): string {
  const by = new Map(inputs.map((p, i) => [p.name ?? '', values[i] ?? '']))
  const params = new Set<string>()
  const filled = path.split('/').map((s) => (s.startsWith(':') ? (params.add(s.slice(1)), encodeURIComponent(by.get(s.slice(1)) ?? '')) : s)).join('/')
  const q = new URLSearchParams([...by].filter(([n]) => !params.has(n))).toString()
  return q ? `${filled}?${q}` : filled
}

/** Can `me` edit routes (the admin or an editor)? */
export const canEdit = (v: ApiView, me?: string) => !!me && [v.admin, ...v.editors].some((a) => a.toLowerCase() === me.toLowerCase())

/** The chain's HTTP APIs (read by `api`, one each) whose target is `target`; one that can't be read is left out. */
export async function apisFor(target: Address, contracts: ContractView[], api: (name: string) => Promise<ApiView>): Promise<ContractView[]> {
  const t = target.toLowerCase()
  const hits = await Promise.all(contracts.filter(isApi).map((c) => api(c.name).then((v) => v.target.toLowerCase() === t, () => false)))
  return contracts.filter(isApi).filter((_, i) => hits[i])
}

/** `routes`, or when blank the default mapping of the target's ABI (`abi` resolves it). */
export async function routesOr(routes: string, abi: () => Promise<Resolved>): Promise<string> {
  if (routes.trim()) return routes
  const r = await abi()
  if (!('abi' in r)) throw new Error('This contract’s functions can’t be read in this browser, so write its routes.')
  return mappingText(defaultMapping(r.abi))
}
