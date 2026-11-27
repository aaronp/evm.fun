// Pure view helpers for the Chains screens (the prototype's presentation helpers).
import { formatCode, normalizeCode, type AccessView, type ChainRecord, type Role } from '@evmb/workspace'
import { C, short } from '../theme'

const INVALID = "That code isn't valid. Check it and try again."
const REFUSALS: Record<string, string> = {
  'code expired': 'That code has expired. Ask for a new one.',
  'code used up': 'That code has no deployments left.',
  'code revoked': 'That code was revoked.',
  'no such code': INVALID,
  'bad code': INVALID,
}
/** The worker's refusal reason as the user reads it; any other reason as given. */
export const refusalCopy = (reason: string) => REFUSALS[reason] ?? reason

const OPEN_REFUSALS: Record<string, string> = {
  'bad chain id': 'That isn’t a chain id.',
  'no such chain': 'There’s no chain with that id.',
  'no access to this chain': 'Your key can’t read that chain. Ask its owner to add you.',
}
/** `openShared`'s refusal as the user reads it; any other reason as given. */
export const openRefusalCopy = (reason: string) => OPEN_REFUSALS[reason] ?? reason

/** `grant`/`revoke`'s refusal as the user reads it; any other reason as given. */
export const accessErrorCopy = (reason: string) => (reason === 'bad address' ? 'That isn’t an address.' : reason)

const BADGE = { admin: 'Admin', writer: 'Write', reader: 'Read' } as const
/** Who has access, admin first; Remove on anyone but the admin and `me` (my address). */
export const accessRows = (a: AccessView, me?: string) => [
  { address: a.admin as string, badge: 'Admin' as const },
  ...a.members.map((m) => ({ address: m.address as string, badge: BADGE[m.role] })),
].map((r) => ({ ...r, short: short(r.address), canRemove: r.badge !== 'Admin' && r.address.toLowerCase() !== me?.toLowerCase() }))

/** Chain `id`'s link: this app with `?chain=` (opens Open a chain, filled in). */
export const chainLink = (id: string, loc: { origin: string; pathname: string } = location) => `${loc.origin}${loc.pathname}?chain=${id}`

/** App's open dialog: New chain, Open a chain (with a `?chain=` link's id), or Deploy for a chain (with a `?code=` link's code). */
export type Dialog = { kind: 'new' } | { kind: 'open'; id?: string } | { kind: 'deploy'; id: string; code?: string }
/** The dialog a link opens at start: Open a chain for `?chain=`, else New chain for `?code=` (nothing is added until the user does). */
export const linkDialog = (linkCode?: string, linkChain?: string): Dialog | undefined =>
  linkChain ? { kind: 'open', id: linkChain } : linkCode ? { kind: 'new' } : undefined
/** The `chain` of a `?chain=` link, as given (`openShared` normalises it). */
export const chainFromSearch = (search: string) => new URLSearchParams(search).get('chain') || undefined
/** After New chain creates `id`: Deploy with the link's code, if any; else nothing. */
export const afterCreate = (linkCode: string | undefined, id: string): Dialog | undefined => (linkCode ? { kind: 'deploy', id, code: linkCode } : undefined)
/**
 * After a deploy failed with `reason`, by the chain's status then: unfinished closes Deploy (Deployment shows Retry); deployed
 * (`names not copied`) closes it with the reason as a notice (ChainDetail offers Retry copying names); else the modal shows it.
 */
export const afterDeployError = (status: ChainRecord['status'] | undefined, reason: string): { close: boolean; notice?: string } =>
  status === 'unfinished' ? { close: true } : status === 'deployed' ? { close: true, notice: reason } : { close: false }

/** The `code` of a `?code=` link, normalised and shown as the user would type it. */
export function codeFromSearch(search: string): string | undefined {
  const c = new URLSearchParams(search).get('code')
  return c ? formatCode(normalizeCode(c)) : undefined
}

// the prototype's STATUS, plus unfinished (its warning colours)
export const STATUS: Record<ChainRecord['status'], { label: string; bg: string; fg: string; dot: string }> = {
  local: { label: 'Local', bg: '#F2F4F7', fg: '#344054', dot: C.dotLocal },
  deployed: { label: 'Deployed', bg: '#ECFDF3', fg: '#067647', dot: C.dotDeployed },
  unfinished: { label: 'Unfinished', bg: '#FFFAEB', fg: '#B54708', dot: C.warn },
  shared: { label: 'Shared with you', bg: '#EEF4FF', fg: '#3538CD', dot: C.dotShared },
}
/** My access to my own chains (I created them all here). */
export const MY_ACCESS = 'Admin'
/** Whether `c` was deployed by a key other than `me` (its grant, and its Admin, are that key's). */
export const byOther = (c: ChainRecord, me?: string) => !!c.by && !!me && c.by.toLowerCase() !== me.toLowerCase()
/** `admin` → `Admin`. */
export const roleLabel = (r: Role) => r[0]!.toUpperCase() + r.slice(1)

const PALETTE = ['#3B5BDB', '#107569', '#6941C6', '#B54708', '#C11574', '#175CD3', '#344054']
/** A chain's glyph colour, stable per id. */
export const chainColor = (id: string) => PALETTE[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % PALETTE.length]!

export function initials(name: string) {
  const s = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return s === '' ? '?' : s
}

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
export function ago(now: number, t: number) {
  const d = Math.max(0, now - t)
  if (d < MIN) return 'just now'
  if (d < HOUR) return `${Math.floor(d / MIN)} min ago`
  if (d < DAY) return `${Math.floor(d / HOUR)} h ago`
  const days = Math.floor(d / DAY)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The prototype's checkChainName (`exceptId`: the chain being renamed): null when ok. */
export function checkChainName(chains: ChainRecord[], name: string, exceptId?: string): string | null {
  if (name.trim() === '') return 'Give the chain a name.'
  return chains.some((c) => c.id !== exceptId && sameName(c.name, name)) ? `You already have a chain called “${name.trim()}”.` : null
}

/** The prototype's S.avatar (square). */
export const glyph = (id: string, size: number) => ({
  flex: 'none', width: size, height: size, display: 'grid', placeItems: 'center', color: '#FFFFFF', fontWeight: 700,
  fontSize: Math.round(size / 3), background: chainColor(id), borderRadius: Math.round(size / 4),
}) as const

/** The prototype's S.badge. */
export const badge = (s: ChainRecord['status']) => ({
  display: 'inline-flex', alignItems: 'center', padding: '3px 8px', borderRadius: 999, fontSize: 12, fontWeight: 500,
  whiteSpace: 'nowrap', background: STATUS[s].bg, color: STATUS[s].fg,
}) as const
