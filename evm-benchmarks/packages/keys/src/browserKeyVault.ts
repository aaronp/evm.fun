import { bytesToHex, getAddress, hexToBytes, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount, type LocalAccount } from 'viem/accounts'
import { aesKey, decrypt, encrypt, randomBytes } from './crypto'
import { KeyNotFound, WrongPassphrase, type Unlocked, type KeyGenerator, type KeyPersistence, type KeyScope, type KeyVault, type Mechanism, type StoredKey, type UnlockProvider } from './types'

const sameBytes = (x: Uint8Array, y: Uint8Array) => x.length === y.length && x.every((b, i) => b === y[i])

/** Keys encrypted at rest (AES-256-GCM, key from the grant of the key's own mechanism); decrypted signers kept until lock() or idle. */
export class BrowserKeyVault implements KeyVault, KeyGenerator {
  readonly id = 'browser'
  private readonly persistence: KeyPersistence
  private readonly providers = new Map<Mechanism, UnlockProvider>()
  private readonly mechanism: Mechanism
  private readonly idleLockMs: number
  private signers = new Map<string, Promise<LocalAccount>>()
  private ready = new Set<string>() // addresses whose cached signer has resolved (a pending unlock isn't open)
  private readonly onLock: (() => void) | undefined
  private salt: Promise<Uint8Array> | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private epoch = 0 // bumped by lock(); an unlock that started before a lock() doesn't cache its signer

  /** `provider` is the default for generate()/importKey() without a mechanism. */
  constructor(o: { persistence: KeyPersistence; provider: UnlockProvider; providers?: UnlockProvider[]; idleLockMs?: number; onLock?: () => void }) {
    this.onLock = o.onLock
    this.persistence = o.persistence
    for (const p of [...(o.providers ?? []), o.provider]) this.providers.set(p.mechanism ?? p.ref.mechanism, p)
    this.mechanism = o.provider.mechanism ?? o.provider.ref.mechanism
    this.idleLockMs = o.idleLockMs ?? 15 * 60_000
  }

  async list() { return (await this.persistence.list()).map((e) => e.address) }
  async hasKey(a: Address) { return (await this.find(a)) !== undefined }

  async resolve(a: Address, purpose: string): Promise<KeyScope> {
    if (!(await this.find(a))) throw new KeyNotFound(a)
    await this.signer(a, purpose)
    return { withSigner: async (fn) => fn(await this.signer(a, purpose)) }
  }

  async mechanismOf(a: Address): Promise<Mechanism | undefined> { return (await this.find(a))?.ref.mechanism }

  generate(mechanism = this.mechanism) { return this.add(generatePrivateKey(), 'generate', mechanism) }

  /** Idempotent for a held address (no prompt, whatever its mechanism). */
  async importKey(privateKey: Hex, mechanism = this.mechanism): Promise<Address> {
    const { address } = privateKeyToAccount(privateKey)
    return (await this.find(address)) ? address : this.add(privateKey, 'import', mechanism)
  }

  /**
   * Re-encrypt a held key under another mechanism: same address and createdAt, the cached signer stays.
   * Asks for the current unlock (a cached signer can't give back its private key) and then the new one;
   * with keys of the new mechanism held, its secret must open one of them (as add does). Any failure leaves storage as it was;
   * a key removed or changed while a prompt was open fails with KeyNotFound and isn't written back.
   */
  async reprotect(a: Address, mechanism: Mechanism): Promise<void> {
    const e = await this.find(a)
    if (!e) throw new KeyNotFound(a)
    if (e.ref.mechanism === mechanism) return
    const plain = await this.withKey('reprotect', e.ref.mechanism, (key) => this.decryptKey(key, e))
    try {
      const held = (await this.persistence.list()).filter((h) => h.ref.mechanism === mechanism)
      await this.withKey('reprotect', mechanism, async (key, g) => {
        if (held[0]) await this.open(key, held[0])
        const { iv, ciphertext } = await encrypt(key, plain)
        // removed or re-encrypted (another tab, another reprotect) while a prompt was open: never write it back
        // ponytail: check-then-store isn't atomic across tabs; a transaction in KeyPersistence if that window matters
        const now = await this.find(a)
        if (!now || now.ref.mechanism !== e.ref.mechanism || !sameBytes(now.iv, e.iv) || !sameBytes(now.encryptedPrivateKey, e.encryptedPrivateKey)) throw new KeyNotFound(a)
        await this.persistence.store({ ...e, encryptedPrivateKey: ciphertext, iv, ref: g.ref })
      })
    } finally {
      plain.fill(0)
    }
  }

  /** True when a decrypted signer is cached (resolved) or the key needs no unlock; never prompts. */
  async isOpen(a: Address): Promise<boolean> {
    const e = await this.find(a)
    return !!e && (e.ref.mechanism === 'none' || this.ready.has(a.toLowerCase()))
  }

  /** Forget this key (its unlocked signer first, then storage); never prompts, doesn't lock other keys. */
  async remove(a: Address): Promise<void> {
    const l = a.toLowerCase()
    this.signers.delete(l)
    this.ready.delete(l)
    await this.persistence.remove(a)
  }

  /** Forget decrypted signers. */
  lock() {
    this.epoch++
    this.signers.clear()
    this.ready.clear()
    clearTimeout(this.timer)
    this.timer = undefined
    this.onLock?.()
  }

  private async find(a: Address) {
    const l = a.toLowerCase()
    return (await this.persistence.list()).find((e) => e.address.toLowerCase() === l)
  }

  private walletSalt() {
    return (this.salt ??= this.persistence.ensureMeta('wallet-salt', () => randomBytes(32)).catch((e) => { this.salt = undefined; throw e }))
  }

  private async withKey<A>(purpose: string, mechanism: Mechanism, fn: (key: CryptoKey, g: Unlocked) => Promise<A>): Promise<A> {
    const provider = this.providers.get(mechanism)
    if (!provider) throw new Error(`No unlock for "${mechanism}" keys in this browser.`)
    const salt = await this.walletSalt()
    return provider.withUnlocked({ salt, purpose }, async (g) => fn(await aesKey(g.secret, salt), g))
  }

  /** The private key bytes; the caller zeroes them. */
  private decryptKey(key: CryptoKey, e: StoredKey): Promise<Uint8Array> {
    // Only a passphrase can be wrong (and re-asked); any other mechanism failing would re-fail forever.
    return decrypt(key, e.iv, e.encryptedPrivateKey).catch(() => {
      throw e.ref.mechanism === 'passphrase' ? new WrongPassphrase() : new Error(`This key couldn't be opened with its ${e.ref.mechanism === 'none' ? 'stored secret' : 'passkey'}.`)
    })
  }

  private async open(key: CryptoKey, e: StoredKey): Promise<LocalAccount> {
    const plain = await this.decryptKey(key, e)
    try {
      return privateKeyToAccount(bytesToHex(plain))
    } finally {
      plain.fill(0)
    }
  }

  /** The cached signer, or unlock it (one prompt even for concurrent callers). */
  private signer(a: Address, purpose: string): Promise<LocalAccount> {
    const k = a.toLowerCase()
    let p = this.signers.get(k)
    // a cache hit re-checks storage: a scope held before a removal (e.g. in another tab) can't sign with the deleted key
    if (p) p = p.then(async (s) => { if (!(await this.find(a))) { this.signers.delete(k); this.ready.delete(k); throw new KeyNotFound(a) } return s })
    else {
      p = (async () => {
        const e = await this.find(a)
        if (!e) throw new KeyNotFound(a)
        return this.withKey(purpose, e.ref.mechanism, (key) => this.open(key, e))
      })()
      this.signers.set(k, p)
      p.then(() => { if (this.signers.get(k) === p) this.ready.add(k) }, () => {})
      p.catch(() => { if (this.signers.get(k) === p) this.signers.delete(k) })
    }
    return p.then((s) => (this.touch(), s))
  }

  private async add(privateKey: Hex, purpose: string, mechanism: Mechanism): Promise<Address> {
    const account = privateKeyToAccount(privateKey)
    const epoch = this.epoch
    const held = (await this.persistence.list()).filter((e) => e.ref.mechanism === mechanism)
    await this.withKey(purpose, mechanism, async (key, g) => {
      // With keys of this mechanism held, the secret must open one of them; the first one is accepted as is.
      if (held[0]) await this.open(key, held[0])
      const plain = hexToBytes(privateKey)
      const { iv, ciphertext } = await encrypt(key, plain).finally(() => plain.fill(0))
      await this.persistence.store({ address: getAddress(account.address), encryptedPrivateKey: ciphertext, iv, ref: g.ref, createdAt: Date.now() })
    })
    if (epoch === this.epoch) {
      this.signers.set(account.address.toLowerCase(), Promise.resolve(account))
      this.ready.add(account.address.toLowerCase())
      this.touch()
    }
    return account.address
  }

  private touch() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.lock(), this.idleLockMs)
    ;(this.timer as { unref?: () => void }).unref?.()
  }
}
