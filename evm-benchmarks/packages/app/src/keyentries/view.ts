// The Key entries table's view: an entry as a row, and its refusals as copy.
import type { Address } from 'viem'
import type { KeyEntryView } from '@evmb/workspace'
import { text } from '../state'

export type EntryRow = { key: Address; name: string; algorithm: string; wallet: string; added: string; groups: string }

/** Each entry as shown: its wallet by `walletLabel` (a registered wallet's label, else its id), `—` with none; its key groups joined, `—` with none. */
export const entryRows = (entries: KeyEntryView[], walletLabel: (id: string) => string): EntryRow[] => entries.map((e) => ({
  key: e.key, name: e.name, algorithm: e.algorithm || '—', wallet: e.walletId ? walletLabel(e.walletId) : '—',
  added: new Date(e.addedAt * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' }), groups: e.groups.join(', ') || '—',
}))

const COPY: [string, string][] = [
  ['not allowed', 'Only admins can change key entries.'],
  ['bad public key', 'That public key isn\'t for this address.'],
  ['key exists', 'That key is already registered.'],
]
/** A Key entries change's refusal as copy, else `text(e)`. */
export const keyEntryError = (e: unknown): string => COPY.find(([r]) => text(e).includes(r))?.[1] ?? text(e)
