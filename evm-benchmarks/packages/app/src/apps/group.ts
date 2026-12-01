// The Contracts grid's apps: one per single (by alias), one per multi-instance kind, and Other contracts for unknown recipes.
import { byPosition, type ContractView } from '@evmb/workspace'
import { plural } from '../chains/view'
import { TYPES, type ContractType } from '../contracts/view'
import { kindOf, type Kind, type Market } from './kinds'

export type AppEntry =
  | { app: string; kind: Kind; single: ContractView }   // a single or Onboarding; app = alias
  | Collection
/** a multi-instance kind's app (`app`: its id), or Other contracts (`other`, no kind) */
export type Collection = { app: string; kind?: Kind; collection: ContractView[]; title: string; count: string }

/** Opens on its own, by alias: a single, or Onboarding (root-only, one per root). */
const direct = (k?: Kind) => !!k && (!!k.single || k.id === 'onboarding')
/** `c`'s app id: its alias when `direct`, a built-in's id, `market:<id>` (never a built-in id or alias), or `other`. */
const appOf = (c: ContractView, k?: Kind) => (direct(k) ? c.name : !k ? 'other' : k.source === 'market' ? `market:${k.id}` : k.id)

/** Alias `alias`'s label in `cs` (its meta's), else the alias. Links and lookups keep the alias. */
export const labelOf = (cs: ContractView[], alias: string) => cs.find((c) => c.name === alias)?.meta.label?.trim() || alias
/** `c`'s icon: its meta's when a type icon id, else its kind's type (Custom without one). */
export const iconOf = (c: ContractView, k?: Kind): ContractType => (c.meta.icon && Object.hasOwn(TYPES, c.meta.icon) ? c.meta.icon as ContractType : k?.type ?? 'Custom')

/** The installed list as apps in display order (`byPosition`), each where its first contract sits; a collection's rows in the same order. */
export function groupApps(installed: ContractView[], market?: Market): AppEntry[] {
  const out: AppEntry[] = []
  for (const c of byPosition(installed)) {
    const kind = kindOf(c, market)
    if (kind && direct(kind)) { out.push({ app: c.name, kind, single: c }); continue }
    const app = appOf(c, kind)
    const e = out.find((x) => x.app === app && 'collection' in x)
    if (e && 'collection' in e) e.collection.push(c)
    else out.push({ app, kind, collection: [c], title: '', count: '' })
  }
  for (const e of out) {
    if (!('collection' in e)) continue
    const k = e.kind
    const [one, many] = k?.noun ?? ['contract', 'contracts']
    e.title = !k ? 'Other contracts' : k.plural ?? (k.name.endsWith('s') ? k.name : `${k.name}s`)
    e.count = plural(e.collection.length, one, many)
  }
  return out
}

/** Where alias `alias` opens: a single as its own app, else as an item of its collection. */
export function place(installed: ContractView[], alias: string, market?: Market): { app: string; item?: string } {
  const c = installed.find((x) => x.name === alias)
  const k = c && kindOf(c, market)
  return direct(k) ? { app: alias } : { app: c ? appOf(c, k) : 'other', item: alias }
}
