import type { Address, Hex } from 'viem'

export type KeyInfo = { address: Address; label?: string; group?: string }
/** What a grant may sign: `chain` is mychain's chain name, `functions` inner-call selectors, `session` the chain's Session (session mode). */
export type Scope = { chain: string; chainId: number; salt?: Hex; contract: Address; functions?: Hex[]; session?: Address }
/** `keys`: those allowed to sign; the wallet picks one. `origin`: filled in by the transport, never the app. */
export type GrantRequest = Scope & { purpose: string; keys: Address[]; origin?: string }
/** EIP-712 typed data, JSON-safe (numbers, not bigints). */
export type TypedDataJson = {
  domain: { name?: string; version?: string; chainId?: number; verifyingContract?: Address; salt?: Hex }
  types: Record<string, { name: string; type: string }[]>
  primaryType: string
  message: Record<string, unknown>
}
export type Payload = { kind: 'typed'; typedData: TypedDataJson }

/** `generator` and `store` are optional: a wallet with neither is complete. */
export interface Wallet { keys(): Promise<KeyInfo[]>; grant(r: GrantRequest): Promise<Grant>; readonly generator?: KeyGenerator; readonly store?: KeyStore }
/** Makes new keys; an algorithm not in `algorithms` rejects `unavailable`. */
export interface KeyGenerator { readonly algorithms: string[]; generate(o: { algorithm: string }): Promise<KeyInfo> }
/** Takes an existing secret on the wallet's own screen, never from the app; a cancelled screen rejects `denied`. */
export interface KeyStore { import(): Promise<KeyInfo> }
export interface Grant { readonly key: KeyInfo; readonly scope: Scope; readonly mode: 'wallet' | 'session'; signer(): Signer; revoke(): Promise<void> }
/** `sign` resolves a 65-byte signature. */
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
