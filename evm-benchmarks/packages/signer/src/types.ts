import type { Address, Hex } from 'viem'

export type KeyInfo = { address: Address; label?: string; group?: string }
/**
 * What a grant may sign: `chain` is mychain's chain name, `functions` inner-call selectors, `session` the chain's Session (session mode).
 * Chain-wide (wallet mode only): `contract: '*'` any target, `chain: '*'` any chain's requests; `deploy` lets a transaction have no `to`.
 */
export type Scope = { chain: string | '*'; chainId: number; salt?: Hex; contract: Address | '*'; deploy?: boolean; functions?: Hex[]; session?: Address }
/** `keys`: those allowed to sign; the wallet picks one. `origin`: filled in by the transport, never the app. */
export type GrantRequest = Scope & { purpose: string; keys: Address[]; origin?: string }
/** EIP-712 typed data, JSON-safe (numbers, not bigints). */
export type TypedDataJson = {
  domain: { name?: string; version?: string; chainId?: number; verifyingContract?: Address; salt?: Hex }
  types: Record<string, { name: string; type: string }[]>
  primaryType: string
  message: Record<string, unknown>
}
/** A transaction as the app sends it: eip1559, value 0, fees 0; `gas` a decimal string; no `to` is a deploy. */
export type TxJson = { chainId: number; nonce: number; to?: Address; data: Hex; gas: string }
/**
 * The worker's request auth fields; the wallet builds the `cf-chain v1` message from them (`requestMessage`). `body`: the
 * request's body, so the wallet can check it hashes to `bodySha256` and see what it signs; a narrow grant needs it.
 */
export type RequestJson = { method: string; target: string; bodySha256: string; ts: string; nonce: string; body?: string }
export type Payload =
  | { kind: 'typed'; typedData: TypedDataJson }
  | { kind: 'transaction'; tx: TxJson }
  | { kind: 'request'; request: RequestJson }

/** `generator` and `store` are optional: a wallet with neither is complete. */
export interface Wallet { keys(): Promise<KeyInfo[]>; grant(r: GrantRequest): Promise<Grant>; readonly generator?: KeyGenerator; readonly store?: KeyStore }
/** Makes new keys; an algorithm not in `algorithms` rejects `unavailable`. */
export interface KeyGenerator { readonly algorithms: string[]; generate(o: { algorithm: string }): Promise<KeyInfo> }
/** Takes an existing secret on the wallet's own screen, never from the app; a cancelled screen rejects `denied`. */
export interface KeyStore { import(): Promise<KeyInfo> }
export interface Grant { readonly key: KeyInfo; readonly scope: Scope; readonly mode: 'wallet' | 'session'; signer(): Signer; revoke(): Promise<void> }
/** `sign` resolves a 65-byte signature for `typed` and `request`, the serialized signed transaction for `transaction`. */
export interface Signer { readonly key: KeyInfo; sign(p: Payload, purpose: string): Promise<Hex> }

export const WALLET_ERROR_CODES = ['denied', 'not-found', 'out-of-scope', 'revoked', 'unavailable'] as const
export type WalletErrorCode = (typeof WALLET_ERROR_CODES)[number]

export class WalletError extends Error {
  readonly code: WalletErrorCode
  constructor(code: WalletErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'WalletError'
    this.code = code
  }
}
