// One current key: a SigningSession whose viem account signs every kind through the chosen wallet's grant.
import type { Address, Hex, LocalAccount, TransactionSerializable } from 'viem'
import { toAccount } from 'viem/accounts'
import { AUTH_VERSION, isRequest, requestMessage } from './protocol'
import { WalletError, type Grant, type GrantRequest, type Payload, type RequestJson, type TypedDataJson } from './types'
import type { Wallets } from './wallets'

/** `account.signAuth` signs request auth with its body (`signRequest` uses it), so a narrow grant can check what it signs. */
export type SigningSession = { key: Address; wallet: string; grant: Grant; account: LocalAccount & { signAuth(r: RequestJson & { body: string }): Promise<Hex> } }
export interface Sessions {
  current(): SigningSession | undefined
  /** Asks `wallet` for one grant over `r`; on success it becomes the current session. A popup wallet must be primed in the click. */
  choose(wallet: string, r: GrantRequest): Promise<SigningSession>
  clear(): void
  /** Called with the new current session (undefined on clear); returns an unsubscribe. */
  onChange(fn: (s?: SigningSession) => void): () => void
}

/** What a wallet's key does with an in-scope payload: the one signing path every wallet shares. */
export function signPayload(account: LocalAccount, p: Payload): Promise<Hex> {
  if (p.kind === 'transaction') {
    const { chainId, nonce, to, data, gas } = p.tx
    return account.signTransaction({ type: 'eip1559', chainId, nonce, to, data, gas: BigInt(gas), value: 0n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })
  }
  if (p.kind === 'request') return account.signMessage({ message: requestMessage(p.request) })
  return account.signTypedData(p.typedData as never)
}

const refuse = (why: string): never => { throw new WalletError('out-of-scope', why) }

const empty = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && v.length === 0)
/** A transaction as the app sends it; anything the payload would drop (value, fees, another type, lists, blobs) is refused, not ignored. */
function txPayload(t: TransactionSerializable): Payload {
  const x = t as Record<string, unknown>
  if ((t.type !== undefined && t.type !== 'eip1559')
    || ['value', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas', 'maxFeePerBlobGas'].some(k => (x[k] ?? 0n) !== 0n)
    || !['accessList', 'authorizationList', 'blobVersionedHashes', 'blobs', 'sidecars'].every(k => empty(x[k])))
    refuse('only eip1559 transactions with value 0, fees 0, and no access or authorization list or blobs')
  if (t.chainId === undefined || t.nonce === undefined || t.gas === undefined) refuse('a transaction needs chainId, nonce and gas')
  return { kind: 'transaction', tx: { chainId: t.chainId!, nonce: t.nonce!, ...(t.to ? { to: t.to } : {}), data: t.data ?? '0x', gas: String(t.gas) } }
}

/**
 * signMessage signs only the worker's request auth: the message is parsed back into its fields and the wallet rebuilds it,
 * while an arbitrary message is refused. It carries no body, so only a `'*'` grant signs it; `signRequest` uses `signAuth`.
 */
function requestPayload(message: unknown): Payload {
  const lines = typeof message === 'string' ? message.split('\n') : []
  const [method, target, ...rest] = (lines[1] ?? '').split(' ')
  const request = { method, target, bodySha256: lines[2], ts: lines[3], nonce: lines[4] }
  if (lines.length !== 5 || lines[0] !== AUTH_VERSION || rest.length || !isRequest(request) || requestMessage(request) !== message)
    refuse('signMessage signs only cf-chain request auth')
  return { kind: 'request', request }
}

/** EIP-712 typed data with bigints as numbers (the wire is JSON); one past 2^53 is refused rather than rounded. */
const typedJson = (td: unknown): TypedDataJson => JSON.parse(JSON.stringify(td, (_, v) =>
  typeof v !== 'bigint' ? v : v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= 0n ? Number(v) : refuse('a typed-data number past 2^53')))

const revoke = (g?: Grant) => { if (g) Promise.resolve().then(() => g.revoke()).catch(() => {}) }

/** A wallet's refusal that means the session can't sign again: its popup closed, its grant revoked or forgotten. */
const DEAD = ['unavailable', 'revoked', 'not-found']

/**
 * Only a later choose that succeeds (or a clear) supersedes an earlier one; a later one that fails doesn't. A grant that stops
 * being current (replaced, cleared, or a superseded choose's own) is revoked, its errors ignored. A current session whose
 * signer refuses `unavailable`, `revoked` or `not-found` is cleared (Sign in), so nothing keeps asking a dead wallet.
 */
export function createSessions(wallets: Wallets): Sessions {
  let current: SigningSession | undefined
  let started = 0, applied = 0
  const listeners = new Set<(s?: SigningSession) => void>()
  const set = (n: number, s?: SigningSession) => {
    const old = current
    applied = n; current = s
    revoke(old?.grant)
    for (const fn of listeners) fn(s)
  }
  return {
    current: () => current,
    async choose(id, r) {
      const n = ++started
      const found = wallets.get(id)
      if (!found.ok) throw new WalletError('not-found', `no wallet ${id}`)
      const grant = await found.wallet.grant(r)
      const sign = (p: Payload) => grant.signer().sign(p, r.purpose).catch((e: unknown) => {
        if (e instanceof WalletError && DEAD.includes(e.code) && current === s) set(++started)
        throw e
      })
      const account = Object.assign(toAccount({
        address: grant.key.address,
        signMessage: async ({ message }) => sign(requestPayload(message)),
        signTransaction: async t => sign(txPayload(t)),
        signTypedData: async td => sign({ kind: 'typed', typedData: typedJson(td) }),
      }), { signAuth: (q: RequestJson & { body: string }) => sign({ kind: 'request', request: q }) })
      const s: SigningSession = { key: grant.key.address, wallet: id, grant, account }
      if (n > applied) set(n, s)
      else revoke(grant) // superseded while in flight: returned to its caller, but never current
      return s
    },
    clear: () => set(++started),
    onChange: fn => { listeners.add(fn); return () => void listeners.delete(fn) },
  }
}
