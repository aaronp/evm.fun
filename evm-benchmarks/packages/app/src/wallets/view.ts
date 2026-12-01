// The Wallets section's view: a wallet's keys as rows (named from the selected chain's key groups), and its refusals as copy.
import type { Address } from 'viem'
import type { KeyGroupView } from '@evmb/workspace'
import { WalletError, type KeyInfo } from '@mychain/signer'
import { labelOf } from '../contracts/view'
import { cancelled, text } from '../state'

export type KeyRow = { address: Address; label?: string; algorithm: string; name: string; groups: string }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Each of a wallet's `keys` with, from the chain's KeyGroup entries listing it, the first entry's algorithm and name and
 * every listing group's label; `—` when no group lists it; blanks when `groups` is undefined (no chain, or not read).
 * The wallet's own `label` (This browser: the key's protection) rides along.
 */
export function keyRows(keys: KeyInfo[], groups: KeyGroupView[] | undefined): KeyRow[] {
  return keys.map(({ address, label }) => {
    const key = label === undefined ? { address } : { address, label }
    if (!groups) return { ...key, algorithm: '', name: '', groups: '' }
    const listing = groups.filter((g) => g.keys.some((k) => same(k.key, address)))
    const first = listing[0]?.keys.find((k) => same(k.key, address))
    if (!first) return { ...key, algorithm: '—', name: '—', groups: '—' }
    return { ...key, algorithm: first.algorithm || '—', name: first.name || '—', groups: listing.map((g) => labelOf([g], g.name)).join(', ') }
  })
}

/**
 * A Connect, Generate or Import refusal from wallet `label`, as copy: cancelled (its screen or the passphrase prompt),
 * its window closed, can't (a bare `unavailable` or the serving end's "does not …"), else `text(e)`.
 */
export function walletError(e: unknown, label: string): string {
  if (cancelled(e)) return 'Cancelled.'
  if (e instanceof WalletError && e.code === 'unavailable') {
    if (e.message === 'the wallet window closed') return `The ${label} window closed.`
    if (e.message === 'unavailable' || / does not /.test(e.message)) return `${label} can't do that.`
  }
  return text(e)
}
