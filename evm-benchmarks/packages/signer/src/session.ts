// One current key: a SigningSession whose viem account signs every kind through the chosen wallet's grant.
import type { Address, Hex, LocalAccount, TransactionSerializable } from 'viem'
import { toAccount } from 'viem/accounts'
import { AUTH_VERSION, isRequest, requestMessage } from './protocol'
import { WalletError, type Grant, type GrantRequest, type Payload, type TypedDataJson } from './types'
import type { Wallets } from './wallets'

export type SigningSession = { key: Address; wallet: string; grant: Grant; account: LocalAccount }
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

/** A transaction as the app sends it; anything the payload would drop (value, fees, another type) is refused, not ignored. */
function txPayload(t: TransactionSerializable): Payload {
  if ((t.type !== undefined && t.type !== 'eip1559') || (t.value ?? 0n) !== 0n || (t.maxFeePerGas ?? 0n) !== 0n || (t.maxPriorityFeePerGas ?? 0n) !== 0n
    || (t as { accessList?: unknown[] }).accessList?.length)
    refuse('only eip1559 transactions with value 0, fees 0 and no access list')
  if (t.chainId === undefined || t.nonce === undefined || t.gas === undefined) refuse('a transaction needs chainId, nonce and gas')
  return { kind: 'transaction', tx: { chainId: t.chainId!, nonce: t.nonce!, ...(t.to ? { to: t.to } : {}), data: t.data ?? '0x', gas: String(t.gas) } }
}

/**
 * signMessage signs only the worker's request auth: the message is parsed back into its fields and the wallet rebuilds it,
 * so `signRequest(account, …)` works unchanged while an arbitrary message is refused.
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

export function createSessions(wallets: Wallets): Sessions {
  let current: SigningSession | undefined
  let seq = 0
  const listeners = new Set<(s?: SigningSession) => void>()
  const set = (s?: SigningSession) => { current = s; for (const fn of listeners) fn(s) }
  return {
    current: () => current,
    async choose(id, r) {
      const n = ++seq
      const found = wallets.get(id)
      if (!found.ok) throw new WalletError('not-found', `no wallet ${id}`)
      const grant = await found.wallet.grant(r)
      const sign = (p: Payload) => grant.signer().sign(p, r.purpose)
      const account = toAccount({
        address: grant.key.address,
        signMessage: async ({ message }) => sign(requestPayload(message)),
        signTransaction: async t => sign(txPayload(t)),
        signTypedData: async td => sign({ kind: 'typed', typedData: typedJson(td) }),
      })
      const s: SigningSession = { key: grant.key.address, wallet: id, grant, account }
      if (n === seq) set(s) // a slower earlier choose never replaces a later one, or a clear
      return s
    },
    clear: () => { seq++; set(undefined) },
    onChange: fn => { listeners.add(fn); return () => void listeners.delete(fn) },
  }
}
