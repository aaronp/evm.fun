import type { KeyGroupView, KeyView } from '@evmb/workspace'
import { text } from '../state'

type Label = { id: string; label: string }

/** How many of `keys` each wallet holds, e.g. `This browser ×1 · Simple wallet ×2`: in `labels`' (registration) order, then unregistered ids by id. */
export function walletMix(keys: KeyView[], walletOf: (k: KeyView) => string, labels: Label[]): string {
  const n = new Map<string, number>()
  for (const k of keys) n.set(walletOf(k), (n.get(walletOf(k)) ?? 0) + 1)
  const known = labels.filter((l) => n.has(l.id)).map((l) => `${l.label} ×${n.get(l.id)}`)
  const other = [...n.keys()].filter((id) => !labels.some((l) => l.id === id)).sort().map((id) => `${id} ×${n.get(id)}`)
  return [...known, ...other].join(' · ')
}

/** Each wallet in `list` with how many of this chain's keys (across `groups`, each key once per wallet) it holds; `onChain` undefined while `groups` is. */
export function walletRows(list: Label[], groups: KeyGroupView[] | undefined, walletOf: (k: KeyView) => string): (Label & { onChain?: number })[] {
  if (!groups) return list.map((w) => ({ ...w }))
  const held = new Set(groups.flatMap((g) => g.keys.map((k) => `${walletOf(k)}|${k.key.toLowerCase()}`)))
  return list.map((w) => ({ ...w, onChain: [...held].filter((h) => h.startsWith(`${w.id}|`)).length }))
}

/** A key group change's error as shown: the contract's `last key` refusal as copy, else `text(e)`. */
export const keyGroupError = (e: unknown): string => (text(e).includes('last key') ? 'A key group needs at least one key.' : text(e))
