import type { Contract } from '@evmb/contracts'
import { kinds } from '../apps/kinds'
import { typeOf, type ContractType } from '../contracts/view'
import type { MarketEntry } from './market'

export type Item = {
  key: string; id: string; name: string; type: ContractType; version: string; publisher: string; roles: string[]; desc: string
  note?: string; source: 'builtin' | 'market'; entry?: MarketEntry
}

/** A built-in's package contract (for its bytecode and ABI). */
export const builtinContract = (id: string): Contract | undefined => kinds().find((k) => k.source === 'builtin' && k.id === id)?.contract

/** The marketplace's entries as `Community`; an unknown type is Custom. */
export function items(market: MarketEntry[], marketUrl: string): Item[] {
  return market.map((e): Item => ({
    key: `market:${marketUrl}#${e.id}`, id: e.id, name: e.name, type: typeOf(e.type),
    version: e.version, publisher: 'Community', roles: e.roles, desc: e.desc, source: 'market', entry: e,
  }))
}

/** `kv`, then `kv-2`, `kv-3` … among `taken`. A slug is lowercase a-z, 0-9, '-', at most 32. */
export function defaultName(id: string, taken: string[]): string {
  const slug = id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'contract'
  for (let n = 1; ; n++) {
    const name = n === 1 ? slug : `${slug}-${n}`
    if (!taken.includes(name)) return name
  }
}

