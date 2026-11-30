// The approval page's message handling and choices, pure. A site opens `<app>?approve` as a popup and posts one
// session request; the page answers only that window's origin, never '*'.
import type { Abi, Address } from 'viem'
import { MAX_SESSION_S, abiHash, parseSessionRequest, type ContractView, type SessionRefused, type SessionReply, type SessionRequest } from '@evmb/workspace'
import { WalletError } from '@mychain/signer'
import { THIS_BROWSER } from '../wallets/wallets'

export type Inbox = { origin?: string; request?: SessionRequest; seen: Set<string> }
type Post<M> = { message: M; targetOrigin: string }

/** An http(s) origin exactly as the browser forms one; not 'null' (sandboxed, file://) or another scheme, which can't be replied to or named. */
const webOrigin = (o: string) => {
  try { const u = new URL(o); return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === o } catch { return false }
}

/**
 * `box` with `ev`'s request recorded (and its origin as the site), or `box` itself when `ev` isn't from `opener`, isn't
 * a v1 request, isn't from an http(s) origin, repeats an id, or comes after the first request.
 */
export function receive(box: Inbox, ev: { source: unknown; origin: string; data: unknown }, opener: unknown): Inbox {
  if (opener == null || ev.source !== opener || !webOrigin(ev.origin)) return box
  const r = parseSessionRequest(ev.data)
  if (!r || box.seen.has(r.id)) return box
  const seen = new Set(box.seen).add(r.id)
  return box.request ? { ...box, seen } : { origin: ev.origin, request: r, seen }
}

const CHOICES = [['1 hour', 3600], ['1 day', 86400], ['7 days', 7 * 86400], ['30 days', MAX_SESSION_S]] as const

/** The duration choices; the default is the smallest one ≥ `ttl` (seconds), else 30 days. */
export function durations(ttl: number): { label: string; seconds: number; default: boolean }[] {
  const pick = CHOICES.find(([, s]) => s >= ttl)?.[1] ?? MAX_SESSION_S
  return CHOICES.map(([label, seconds]) => ({ label, seconds, default: seconds === pick }))
}

/** A requested ttl as shown: `2 days`, `1 hour`, `90 seconds`. */
export function ttlLabel(s: number): string {
  const [n, unit] = s % 86400 === 0 ? [s / 86400, 'day'] : s % 3600 === 0 ? [s / 3600, 'hour'] : s % 60 === 0 ? [s / 60, 'minute'] : [s, 'second']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

/** The chain's own identity contracts: never offered to a site, whatever its request's ABI hash. */
const IDENTITY = new Set(['me', 'profile', 'sessions'])

/** The contracts, other than the identity ones, whose ABI (from `abiOf`) hashes to what the request wants. */
export function candidates(want: SessionRequest['want'], contracts: ContractView[], abiOf: (c: ContractView) => Abi | undefined): ContractView[] {
  return contracts.filter((c) => { const abi = abiOf(c); return !IDENTITY.has(c.name) && !!abi && abiHash(abi).toLowerCase() === want.abiHash.toLowerCase() })
}

const to = (box: Inbox) => {
  if (!box.request || !box.origin) throw new Error('no request')
  return { id: box.request.id, targetOrigin: box.origin }
}

/** The session reply to the request in `box`, for its origin only. */
export function reply(box: Inbox, r: Omit<SessionReply, 'type' | 'v' | 'id'>): Post<SessionReply> {
  const { id, targetOrigin } = to(box)
  return { message: { type: 'evmb:session', v: 1, id, ...r }, targetOrigin }
}

/** The refusal of the request in `box`, for its origin only. */
export function refusal(box: Inbox, reason: string): Post<SessionRefused> {
  const { id, targetOrigin } = to(box)
  return { message: { type: 'evmb:session-refused', v: 1, id, reason }, targetOrigin }
}

export const NOT_HELD = 'This browser doesn’t hold a key in this chain’s identity.'

export type Choice = { chain: string; node: string; contract(): Promise<Address>; read: boolean; write: boolean; chainWrite: boolean; seconds: number }
type Deps = {
  /** signed through wallet `signWith` (this browser's): one without a key of the chain's identity rejects (nothing sent) */
  approveSession(id: string, a: { key: Address; origin: string; expiry: number; chainWrite: boolean; grants: { target: Address; read: boolean; write: boolean }[] }, signWith: string): Promise<void>
  remember(origin: string): void
  post(r: Post<SessionReply>): void
  /** unix ms */
  now(): number
}

/** Get the contract (deploying it if that was the choice), approve the session, remember the site, then post the reply. Any failure throws before the post. */
export async function approve(box: Inbox, c: Choice, d: Deps): Promise<void> {
  const { request, origin } = box
  if (!request || !origin) throw new Error('no request')
  const contract = await c.contract()
  const expiry = Math.floor(d.now() / 1000) + c.seconds
  await d.approveSession(c.chain, { key: request.key, origin, expiry, chainWrite: c.chainWrite, grants: [{ target: contract, read: c.read, write: c.write }] }, THIS_BROWSER)
    .catch((e) => { throw e instanceof WalletError && e.code === 'not-found' ? new Error(NOT_HELD) : e })
  d.remember(origin)
  d.post(reply(box, { node: c.node, chain: c.chain, contract, expiry, chainWrite: c.chainWrite }))
}
