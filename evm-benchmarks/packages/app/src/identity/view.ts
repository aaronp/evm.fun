import type { Address } from 'viem'
import { siteHash, type ChainRecord, type SessionView, type Workspace } from '@evmb/workspace'

const SITES = 'evmb-app-sites'

/** The origins this browser has approved sessions for (newest last); [] when storage is unavailable. */
export function approvedSites(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SITES) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

/** Add `origin` to `approvedSites()`, once. */
export function rememberSite(origin: string): void {
  const sites = approvedSites()
  if (sites.includes(origin)) return
  try { localStorage.setItem(SITES, JSON.stringify([...sites, origin])) } catch {}
}

/** The origin in `sites` whose `siteHash(origin, s.key)` is the session's. */
export const siteFor = (s: SessionView, sites: string[]): string | undefined =>
  sites.find((o) => siteHash(o, s.key).toLowerCase() === s.siteHash.toLowerCase())

/** A session's expiry as shown: `expired` when past (seconds vs `now` ms). */
export const expiryLabel = (expiry: number, now: number) =>
  expiry * 1000 <= now ? 'expired' : `until ${new Date(expiry * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`

/** A grant as shown: the contract's name (else its short address) and what it may do. */
export const grantLabel = (g: SessionView['grants'][number], short: (a: string) => string) =>
  `${g.name ?? short(g.target)} (${[g.read && 'read', g.write && 'write'].filter(Boolean).join(', ') || 'none'})`

/** Whether a write's reload (for chain `write.id`, by Workspace `write.ws`) still applies: that chain and key are still the selected ones. */
export const stillSelected = <W>(write: { id: string; ws: W }, now: { id?: string; ws?: W }) => write.id === now.id && write.ws === now.ws

/**
 * The identity state as a re-read of chain `id` (by Workspace `ws`) starts: re-reading the shown chain keeps its identity
 * and key groups (so their cards stay mounted and an open group stays open); another chain or key starts empty.
 */
export const rereadIdent = <W, V, G>(x: { id: string; ws: W; v?: V; groups?: G } | undefined, id: string, ws: W): { id: string; ws: W; v?: V; groups?: G } =>
  x?.id === id && x.ws === ws ? { id, ws, v: x.v, groups: x.groups } : { id, ws }

/** Whether a chain's identity and access are read and shown (chain page, You page, wallets): every chain but an unfinished one, which has none yet. */
export const showsIdentity = (status: ChainRecord['status']): boolean => status !== 'unfinished'

/** Whether removing `key` from key group `group` (undefined: `me`, at `meGroup`) takes this device (`me`) out of `me`, so the chain's access must be re-read. */
export const losesAccess = (key: Address, me?: Address, group?: Address, meGroup?: Address): boolean =>
  key.toLowerCase() === me?.toLowerCase() && (!group || group.toLowerCase() === meGroup?.toLowerCase())

/**
 * Chain `id`'s Add key, Remove and Revoke as the cards call them: each primes `by` (the Sign with wallet) first, in the click,
 * then runs through `change` with `by` as signWith (and Add key's `keyWallet` as the new key's wallet id). Add key and
 Remove change key group `group` (default `me`).
 */
export const keyActions = (id: string, change: <T>(fn: (w: Workspace) => Promise<T>) => Promise<T>, prime: (by?: string) => void) => ({
  add: (raw: string, name: string, keyWallet: string, by?: string, group?: Address) => { prime(by); return change((w) => w.addKey(id, raw, name, keyWallet, by, group)) },
  remove: (key: Address, by?: string, group?: Address) => { prime(by); return change((w) => w.removeKey(id, key, by, group)) },
  revoke: (key: Address, by?: string) => { prime(by); return change((w) => w.revokeSession(id, key, by)) },
})
