// The cross-origin wallet protocol: messages over postMessage. The serving end takes the origin from the browser event.
import type { GrantRequest, KeyInfo, Payload, Scope, Grant } from './types'
import { WALLET_ERROR_CODES, type WalletErrorCode } from './types'

export const PROTOCOL = 'mychain-wallet/1'
export type Request = { v: typeof PROTOCOL; id: string } & (
  | { op: 'keys' }
  | { op: 'grant'; request: Omit<GrantRequest, 'origin'> }
  | { op: 'sign'; grant: string; payload: Payload; purpose: string }
  | { op: 'revoke'; grant: string }
  | { op: 'generate'; algorithm: string }
  | { op: 'import' })
export type Reply = { v: typeof PROTOCOL; id: string } & ({ ok: true; result: unknown } | { ok: false; code: WalletErrorCode; message: string })
export type Ready = { v: typeof PROTOCOL; op: 'ready' }
/** A grant's result over the wire; `generate` and `import` results are `KeyInfo`. */
export type GrantResult = { grant: string; key: KeyInfo; scope: Scope; mode: Grant['mode'] }

const obj = (m: unknown): m is Record<string, unknown> => typeof m === 'object' && m !== null && !Array.isArray(m)
const str = (m: unknown): m is string => typeof m === 'string'

const hex = (m: unknown): boolean => str(m) && m.startsWith('0x')
const opt = (m: unknown, ok: (m: unknown) => boolean) => m === undefined || ok(m)
const strs = (m: unknown) => Array.isArray(m) && m.every(str)

function grantRequest(r: Record<string, unknown>): boolean {
  return !('origin' in r) && str(r.chain) && Number.isInteger(r.chainId) && str(r.contract) && str(r.purpose) && strs(r.keys)
    && opt(r.salt, hex) && opt(r.functions, f => strs(f) && (f as string[]).every(hex)) && opt(r.session, str)
}
function payload(p: Record<string, unknown>): boolean {
  const t = p.typedData
  return p.kind === 'typed' && obj(t) && obj(t.domain) && obj(t.types) && str(t.primaryType) && obj(t.message)
}

/** `m` as a request, or undefined when it isn't ours or is malformed. */
export function parseRequest(m: unknown): Request | undefined {
  if (!obj(m) || m.v !== PROTOCOL || !str(m.id)) return undefined
  const ok = m.op === 'keys'
    || (m.op === 'grant' && obj(m.request) && grantRequest(m.request))
    || (m.op === 'sign' && str(m.grant) && obj(m.payload) && payload(m.payload) && str(m.purpose))
    || (m.op === 'revoke' && str(m.grant))
    || (m.op === 'generate' && str(m.algorithm) && m.algorithm !== '')
    || m.op === 'import'
  return ok ? m as Request : undefined
}

/** `m` as a reply or the wallet's ready message, or undefined when it isn't ours or is malformed. */
export function parseReply(m: unknown): Reply | Ready | undefined {
  if (!obj(m) || m.v !== PROTOCOL) return undefined
  if (m.op === 'ready') return m as Ready
  if (!str(m.id)) return undefined
  if (m.ok === true) return m as Reply
  if (m.ok === false && (WALLET_ERROR_CODES as readonly unknown[]).includes(m.code) && str(m.message)) return m as Reply
  return undefined
}
