import type { Contract } from '@evmb/contracts'
import { parseRecipe, type ChainRecord, type ContractView } from '@evmb/workspace'
import { ONBOARDING_DESC, kinds } from '../apps/kinds'
import { typeOf, type ContractType } from '../contracts/view'
import type { MarketEntry } from './market'

export { ONBOARDING_DESC }

export type Item = {
  key: string; id: string; name: string; type: ContractType; version: string; publisher: string; roles: string[]; desc: string
  note?: string; source: 'builtin' | 'market'; entry?: MarketEntry
}

// the Deploy page's built-ins: the kinds a plain deploy installs (the rest need their wiring; plan 41's Install dialog has it)
const DEPLOYABLE = ['token', 'onboarding', 'http-api']
export const builtins: Item[] = kinds().filter((k) => DEPLOYABLE.includes(k.id)).map((k) => ({
  key: `builtin:${k.id}`, id: k.id, name: k.name, type: k.type, version: 'Built-in', publisher: 'Built-in', roles: k.roles ?? [], desc: k.desc,
  ...(k.note ? { note: k.note } : {}), source: 'builtin',
}))

/** A built-in's package contract (for its bytecode and ABI). */
export const builtinContract = (id: string): Contract | undefined => kinds().find((k) => k.source === 'builtin' && k.id === id)?.contract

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
  item.source === 'builtin' ? kinds().find((k) => k.id === item.id)?.can?.(chain) : undefined
