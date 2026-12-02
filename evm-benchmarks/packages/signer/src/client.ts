// A minimal chain client: the worker's request auth (moved from @evmb/node) and nonce, submit and call, so a site needs only viem.
import { keccak256, toBytes, toFunctionSignature, type Abi, type AbiFunction, type Address, type Hex, type LocalAccount } from 'viem'
import { requestMessage } from './protocol'
import type { RequestJson } from './types'

/**
 * An account that may sign request auth from its fields and the body (`signAuth`), so a wallet can check what it signs; a
 * session's account does (a narrow grant needs the body). Any other LocalAccount signs the message (`signMessage`).
 */
export type AuthAccount = LocalAccount & { signAuth?(r: RequestJson & { body: string }): Promise<Hex> }

const AUTH_PARAMS = ['ts', 'nonce', 'sig']

/** The path and query a request signs, without its own auth params (a socket URL carries them in its query). */
export function canonicalTarget(url: URL) {
  const u = new URL(url)
  for (const p of AUTH_PARAMS) u.searchParams.delete(p)
  return u.pathname + u.search
}

export async function sha256Hex(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The `cf-chain v1` message for a request; throws on a field the format can't carry. */
export const authMessage = async (method: string, url: URL, body: string, ts: string, nonce: string) =>
  requestMessage({ method, target: canonicalTarget(url), bodySha256: await sha256Hex(body), ts, nonce })

/**
 * EIP-191 personal_sign over the request's auth message, with a fresh ts and nonce: through `account.signAuth` with the body
 * when it has one (a session's account), else `signMessage`. The one seam every signed request goes through.
 */
export async function signRequest(account: AuthAccount, method: string, url: URL, body: string) {
  const ts = String(Math.floor(Date.now() / 1000))
  const nonce = crypto.randomUUID()
  const r: RequestJson = { method, target: canonicalTarget(url), bodySha256: await sha256Hex(body), ts, nonce }
  const sig = account.signAuth ? await account.signAuth({ ...r, body }) : await account.signMessage({ message: requestMessage(r) })
  return { ts, nonce, sig }
}

export class NodeError extends Error {
  constructor(readonly status: number, readonly error: string) { super(`${status}: ${error}`) }
}

/**
 * One request to the worker and its JSON body ({} when none), whatever the status; signed (x-ts, x-nonce, x-sig) when `account`
 * is given. `timeoutMs` (default 30 s): a hung request rejects with a TimeoutError.
 */
export async function workerRequest(baseUrl: string, method: string, path: string, body?: unknown, o: { account?: LocalAccount; headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ res: Response; body: unknown }> {
  const url = new URL(path, baseUrl)
  const text = body === undefined ? '' : JSON.stringify(body)
  const headers: Record<string, string> = { ...(text ? { 'content-type': 'application/json' } : {}), ...o.headers }
  if (o.account) {
    const s = await signRequest(o.account, method, url, text)
    Object.assign(headers, { 'x-ts': s.ts, 'x-nonce': s.nonce, 'x-sig': s.sig })
  }
  // not AbortSignal.timeout: its timer outlives the request; this one is cleared as soon as the body is read
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(new DOMException('request timed out', 'TimeoutError')), o.timeoutMs ?? 30_000)
  try {
    const res = await fetch(url, { method, headers, body: text || undefined, signal: ctl.signal })
    const out = await res.json().catch(() => { if (ctl.signal.aborted) throw ctl.signal.reason; return {} })
    return { res, body: out }
  } finally { clearTimeout(timer) }
}

/** As workerRequest, but a non-2xx status throws NodeError with the worker's error text. */
export async function workerJson<T>(baseUrl: string, method: string, path: string, body?: unknown, o?: Parameters<typeof workerRequest>[4]): Promise<T> {
  const r = await workerRequest(baseUrl, method, path, body, o)
  if (!r.res.ok) throw new NodeError(r.res.status, (r.body as { error?: string }).error ?? r.res.statusText)
  return r.body as T
}

export interface BlockSummary { number: number; hash: string; stateRoot: string }
/**
 * One submitted tx's outcome. `refused` txs are not on chain: `nonce` = wrong nonce for its sender now, `invalid` = anything else.
 * A mined tx whose receipt status is 0 has `reverted`: its revert reason, or `tx reverted` when none is known.
 */
export type TxResult = { hash: Hex; result: 'mined'; block: number; reverted?: string } | { hash: Hex; result: 'refused'; code: 'nonce' | 'invalid'; reason: string }
/** Submit reply: the head after the request, and one result per tx in request order. */
export interface SubmitResult { head: BlockSummary; results: TxResult[] }

/** The worker's signed reads and writes as `account`; errors are NodeError (worker refused) or TimeoutError. */
export function chainClient(url: string, account: LocalAccount) {
  const req = <T>(method: string, path: string, body?: unknown) => workerJson<T>(url, method, path, body, { account })
  return {
    /** `account`'s next nonce on `chain`. */
    nonce: async (chain: string) => (await req<{ nonce: number }>('GET', `/chains/${chain}/nonce`)).nonce,
    submit: (chain: string, txs: Hex[]) => req<SubmitResult>('POST', `/chains/${chain}/submit`, { txs }),
    /** eth_call `data` to `to` as `account`. */
    call: async (chain: string, to: Address, data: Hex) => (await req<{ result: Hex }>('POST', `/chains/${chain}/call`, { to, data })).result,
  }
}

/** The session-key messages a site and the approval page exchange. */
export type SessionRequest = { type: 'evmb:session-request'; v: 1; id: string; key: Address; want: { name: string; abiHash: Hex; market?: string }; ttl: number }
export type SessionReply = { type: 'evmb:session'; v: 1; id: string; node: string; chain: string; contract: Address; expiry: number; chainWrite: boolean }
export type SessionRefused = { type: 'evmb:session-refused'; v: 1; id: string; reason: string }

/** keccak256 of the ABI's function signatures `name(type,…)` (canonical tuples), sorted and joined by "\n"; events and the rest are ignored. */
export function abiHash(abi: Abi): Hex {
  const sigs = abi.filter((x): x is AbiFunction => x.type === 'function').map((f) => toFunctionSignature(f)).sort()
  return keccak256(toBytes(sigs.join('\n')))
}
