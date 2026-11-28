import type { Address, Hex, TypedDataDefinition } from 'viem'
import type { KeyStore } from './types'

/** Typed data for a key to sign; `purpose` is what the key's prompt shows. */
export type SignRequest = { purpose: string; typedData: TypedDataDefinition }
/** Who signs for a key: this browser's key store, or (later) a wallet. */
export interface Signer {
  has(key: Address): Promise<boolean>
  signTypedData(key: Address, r: SignRequest): Promise<Hex>
}

/** A Signer over this browser's key store. */
export function keyStoreSigner(ks: KeyStore): Signer {
  return {
    has: (key) => ks.hasKey(key),
    signTypedData: async (key, r) => (await ks.resolve(key, r.purpose)).withSigner((s) => s.signTypedData(r.typedData)),
  }
}
