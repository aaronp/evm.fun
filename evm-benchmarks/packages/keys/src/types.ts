import type { Address } from 'viem'
import type { LocalAccount } from 'viem/accounts'

export type UnlockRef =
  | { readonly mechanism: 'passkey-prf'; readonly credentialId: string }
  | { readonly mechanism: 'passphrase'; readonly passphraseId: string }
  | { readonly mechanism: 'none' }
export type Mechanism = UnlockRef['mechanism']
export type Unlocked = { readonly ref: UnlockRef; readonly secret: Uint8Array; readonly salt?: Uint8Array }
export type UnlockOptions = { readonly salt?: Uint8Array; readonly purpose?: string }
export type UnlockProvider = {
  readonly ref: UnlockRef
  readonly mechanism?: Mechanism
  withUnlocked<A>(fn: (g: Unlocked) => Promise<A>): Promise<A>
  withUnlocked<A>(o: UnlockOptions, fn: (g: Unlocked) => Promise<A>): Promise<A>
}
export type KeyScope = { withSigner<A>(fn: (signer: LocalAccount) => Promise<A>): Promise<A> }
export type KeyVault = {
  readonly id: string
  hasKey(a: Address): Promise<boolean>
  list(): Promise<Address[]>
  /** Throws KeyNotFound if the address isn't held. */
  resolve(a: Address, purpose: string): Promise<KeyScope>
  /** True when resolve() would sign without prompting. Optional: a vault without it never needs sign-in. */
  isOpen?(a: Address): Promise<boolean>
}
export type KeyGenerator = { readonly id: string; generate(): Promise<Address> }
export type StoredKey = { address: Address; encryptedPrivateKey: Uint8Array; iv: Uint8Array; ref: UnlockRef; createdAt: number }
export type KeyPersistence = {
  store(e: StoredKey): Promise<void>
  list(): Promise<StoredKey[]>
  /** Deletes the stored key (case-insensitive address); no-op when absent. */
  remove(address: Address): Promise<void>
  getMeta(k: string): Promise<Uint8Array | undefined>
  /** Writes make() only if `k` is absent (atomic, also across tabs); returns the stored value. */
  ensureMeta(k: string, make: () => Uint8Array): Promise<Uint8Array>
}

export class KeyNotFound extends Error {
  constructor(a: Address) {
    super(`Key not found: ${a}`)
    this.name = 'KeyNotFound'
  }
}
export class WrongPassphrase extends Error {
  constructor() {
    super('Wrong passphrase')
    this.name = 'WrongPassphrase'
  }
}
