import { HttpApi, MintableToken, Onboarding, type Contract } from '@evmb/contracts'
import { parseRecipe, type ChainRecord, type ContractView } from '@evmb/workspace'
import { typeOf, type ContractType } from '../contracts/view'
import type { MarketEntry } from './market'

/** The prototype's Onboarding template description. */
export const ONBOARDING_DESC = 'Issues access codes that let someone deploy a chain of their own. Set how long each code lasts and how many deployments it allows.'

export type Item = {
  key: string; id: string; name: string; type: ContractType; version: string; publisher: string; roles: string[]; desc: string
  note?: string; source: 'builtin' | 'market'; entry?: MarketEntry
}

export const builtins: Item[] = [
  { key: 'builtin:token', id: 'token', name: 'Token', type: 'Token', version: 'Built-in', publisher: 'Built-in', roles: ['Owner'],
    desc: 'A fungible token the owner can mint.', note: 'Owner starts as you; hand it over with transferOwnership.', source: 'builtin' },
  { key: 'builtin:onboarding', id: 'onboarding', name: 'Onboarding', type: 'Access', version: 'Built-in', publisher: 'Built-in', roles: ['Issuer'],
    desc: ONBOARDING_DESC, source: 'builtin' },
  { key: 'builtin:http-api', id: 'http-api', name: 'HTTP API', type: 'API', version: 'Built-in', publisher: 'Built-in', roles: ['Admin'],
    desc: 'Serves a contract’s data over HTTP routes, to the people you choose.', note: 'Choose who can edit its routes and who can call it from its page.', source: 'builtin' },
]

/** A built-in's package contract (for its bytecode and ABI). */
export const builtinContract = (id: string): Contract | undefined => ({ token: MintableToken, onboarding: Onboarding, 'http-api': HttpApi } as Record<string, Contract>)[id]

/** Built-ins first, then the marketplace's entries as `Community`; an unknown type is Custom. */
export function items(market: MarketEntry[], marketUrl: string): Item[] {
  return [...builtins, ...market.map((e): Item => ({
    key: `market:${marketUrl}#${e.id}`, id: e.id, name: e.name, type: typeOf(e.type),
    version: e.version, publisher: 'Community', roles: e.roles, desc: e.desc, source: 'market', entry: e,
  }))]
}

/** Is `item` already on the chain? Built-in by recipe id (Onboarding also by its alias); market by index url and id, not version. */
export function onChain(item: Item, installed: ContractView[], marketUrl = ''): boolean {
  return installed.some((c) => {
    if (item.id === 'onboarding' && item.source === 'builtin' && c.name === 'onboarding') return true
    const r = parseRecipe(c.recipe)
    if (!r) return false
    return item.source === 'builtin' ? r.kind === 'builtin' && r.id === item.id : r.kind === 'market' && r.index === marketUrl && r.id === item.id
  })
}

/** `kv`, then `kv-2`, `kv-3` … among `taken`. A slug is lowercase a-z, 0-9, '-', at most 32. */
export function defaultName(id: string, taken: string[]): string {
  const slug = id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'contract'
  for (let n = 1; ; n++) {
    const name = n === 1 ? slug : `${slug}-${n}`
    if (!taken.includes(name)) return name
  }
}

/** Why `item` can't be installed on `chain`, or undefined. */
export const installable = (item: Item, chain: ChainRecord): string | undefined =>
  item.id === 'onboarding' && item.source === 'builtin' && chain.id !== 'root' ? 'Onboarding can only be installed on Root.' : undefined
