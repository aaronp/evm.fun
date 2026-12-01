import { describe, expect, test } from 'bun:test'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { hexToBytes, recoverMessageAddress, type Hex } from 'viem'
import { BrowserKeyVault, KeyNotFound, MemoryKeyPersistence, WrongPassphrase, firstPassphrase, noneProvider, passphraseProvider, type StoredKey } from '../src'

function setup(answers: (string | null)[] | string = 'hunter2', persistence = new MemoryKeyPersistence()) {
  const asked: string[] = []
  const ask = async (purpose: string) => {
    asked.push(purpose)
    return typeof answers === 'string' ? answers : (answers.shift() ?? null)
  }
  const store = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask }) })
  return { store, persistence, asked }
}

const sign = (store: BrowserKeyVault, a: Hex, purpose = 'test') =>
  store.resolve(a, purpose).then((s) => s.withSigner((signer) => signer.signMessage({ message: 'hi' })))

const includes = (hay: Uint8Array, needle: Uint8Array) =>
  Buffer.from(hay).indexOf(Buffer.from(needle)) !== -1

describe('BrowserKeyVault', () => {
  test('generate → list/hasKey; resolve signs a message recoverable to the address', async () => {
    const { store } = setup()
    const a = await store.generate()
    expect(await store.list()).toEqual([a])
    expect(await store.hasKey(a)).toBe(true)
    expect(await store.hasKey(a.toLowerCase() as Hex)).toBe(true)
    store.lock()
    const sig = await sign(store, a)
    expect(await recoverMessageAddress({ message: 'hi', signature: sig })).toBe(a)
  })

  test('persistence holds no plaintext (the private key bytes don\'t appear in any stored field)', async () => {
    const { store, persistence } = setup()
    const pk = generatePrivateKey()
    await store.importKey(pk)
    const raw = hexToBytes(pk)
    const [e] = await persistence.list() as StoredKey[]
    for (const v of Object.values(e!)) if (v instanceof Uint8Array) expect(includes(v, raw)).toBe(false)
    expect(JSON.stringify(e, (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v))).not.toContain(pk.slice(2))
  })

  test('import is idempotent and the imported key signs', async () => {
    const { store, asked } = setup()
    const pk = generatePrivateKey()
    const a = await store.importKey(pk)
    expect(a).toBe(privateKeyToAccount(pk).address)
    expect(await store.importKey(pk)).toBe(a)
    expect(await store.list()).toEqual([a])
    expect(asked.length).toBe(1)
    store.lock()
    const sig = await sign(store, a)
    expect(await recoverMessageAddress({ message: 'hi', signature: sig })).toBe(a)
  })

  test('wrong passphrase → WrongPassphrase, storage unchanged; right one signs', async () => {
    const { store, persistence } = setup(['right', 'wrong', 'wrong', 'right'])
    const a = await store.generate()
    store.lock()
    const before = await persistence.list()
    const meta = () => Promise.all(['wallet-salt', 'passphrase-salt', 'passphrase-id'].map((k) => persistence.getMeta(k)))
    const metaBefore = await meta()
    expect(metaBefore.every((m) => m instanceof Uint8Array)).toBe(true)
    const err = await sign(store, a).catch((e) => e)
    expect(err).toBeInstanceOf(WrongPassphrase)
    expect(err.message).toBe('Wrong passphrase')
    // a wrong passphrase must not add a key either
    expect(await store.importKey(generatePrivateKey()).catch((e) => e)).toBeInstanceOf(WrongPassphrase)
    expect(await persistence.list()).toEqual(before)
    expect(await meta()).toEqual(metaBefore)
    const sig = await sign(store, a)
    expect(await recoverMessageAddress({ message: 'hi', signature: sig })).toBe(a)
  })

  test('cancelled prompt → rejects "cancelled"', async () => {
    const { store, persistence } = setup([null, 'pw', null])
    await expect(store.generate()).rejects.toThrow('cancelled')
    expect(await persistence.list()).toEqual([])
    const a = await store.generate()
    store.lock()
    await expect(sign(store, a)).rejects.toThrow('cancelled')
  })

  test('lock() makes the next resolve prompt again; within the session no second prompt', async () => {
    const { store, asked } = setup()
    const a = await store.generate()
    expect(asked).toEqual(['generate'])
    await sign(store, a)
    await sign(store, a)
    expect(asked.length).toBe(1)
    store.lock()
    await sign(store, a, 'deploy')
    expect(asked).toEqual(['generate', 'deploy'])
    await sign(store, a)
    expect(asked.length).toBe(2)
  })

  test('idle timeout locks', async () => {
    const persistence = new MemoryKeyPersistence()
    const asked: string[] = []
    const provider = passphraseProvider({ persistence, ask: async (p) => (asked.push(p), 'pw') })
    const store = new BrowserKeyVault({ persistence, provider, idleLockMs: 20 })
    const a = await store.generate()
    await Bun.sleep(60)
    await sign(store, a)
    expect(asked.length).toBe(2)
    store.lock()
  })

  test('isOpen: false locked, true after use, false after lock; none always open; unknown false; never asks', async () => {
    const { store, asked } = setup()
    const a = await store.generate()
    store.lock()
    asked.length = 0
    expect(await store.isOpen(a)).toBe(false)
    await sign(store, a)
    expect(await store.isOpen(a)).toBe(true)
    expect(await store.isOpen(a.toLowerCase() as Hex)).toBe(true)
    store.lock()
    expect(await store.isOpen(a)).toBe(false)
    expect(await store.isOpen(privateKeyToAccount(generatePrivateKey()).address)).toBe(false)
    const persistence = new MemoryKeyPersistence()
    const n = new BrowserKeyVault({ persistence, provider: noneProvider({ persistence }) })
    const b = await n.generate()
    n.lock()
    expect(await n.isOpen(b)).toBe(true)
    expect(asked.length).toBe(1)
  })

  test('onLock fires on lock() and on the idle timer', async () => {
    const persistence = new MemoryKeyPersistence()
    let n = 0
    const provider = passphraseProvider({ persistence, ask: async () => 'pw' })
    const store = new BrowserKeyVault({ persistence, provider, idleLockMs: 10, onLock: () => n++ })
    await store.generate()
    store.lock()
    expect(n).toBe(1)
    await store.generate()
    await Bun.sleep(50)
    expect(n).toBe(2)
  })

  test('unknown address → KeyNotFound', async () => {
    const { store, asked } = setup()
    await expect(store.resolve(privateKeyToAccount(generatePrivateKey()).address, 'x')).rejects.toBeInstanceOf(KeyNotFound)
    expect(asked).toEqual([])
  })

  test('two stores with different wallet salts produce different ciphertexts for the same key', async () => {
    const pk = generatePrivateKey()
    const one = setup()
    const two = setup()
    await one.store.importKey(pk)
    await two.store.importKey(pk)
    const [s1, s2] = await Promise.all([one.persistence.getMeta('wallet-salt'), two.persistence.getMeta('wallet-salt')])
    expect(s1!.length).toBe(32)
    expect(s1).not.toEqual(s2)
    const [e1] = await one.persistence.list()
    const [e2] = await two.persistence.list()
    expect(e1!.encryptedPrivateKey).not.toEqual(e2!.encryptedPrivateKey)
  })

  test('lock() during an in-flight generate wins: the new signer is not cached', async () => {
    const { store, asked } = setup()
    const pending = store.generate()
    store.lock()
    const a = await pending
    await sign(store, a)
    expect(asked.length).toBe(2)
    store.lock()
  })

  test('remove forgets the key without prompting or locking others', async () => {
    const { store, asked } = setup()
    const a = await store.generate()
    const b = await store.generate()
    const askedBefore = asked.length
    await store.remove(a.toLowerCase() as Hex)
    expect(await store.list()).toEqual([b])
    expect(await store.hasKey(a)).toBe(false)
    expect(await store.isOpen(a)).toBe(false)
    expect(await store.isOpen(b)).toBe(true)
    await expect(sign(store, a)).rejects.toBeInstanceOf(KeyNotFound)
    await store.remove(a) // absent: no-op
    expect(asked.length).toBe(askedBefore)
  })

  test('remove in one vault: another vault over the same storage fails with KeyNotFound, no onLock', async () => {
    let locks = 0
    const persistence = new MemoryKeyPersistence()
    const mk = () => new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }), onLock: () => { locks++ } })
    const one = mk(), two = mk()
    const a = await one.generate()
    await sign(two, a) // cached in two
    await one.remove(a)
    await expect(sign(two, a)).rejects.toBeInstanceOf(KeyNotFound)
    expect(await two.isOpen(a)).toBe(false)
    expect(locks).toBe(0)
  })

  test('a scope held before a removal (another tab) cannot sign with the deleted key', async () => {
    const persistence = new MemoryKeyPersistence()
    const mk = () => new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
    const one = mk(), two = mk()
    const a = await one.generate()
    const scope = await two.resolve(a, 'test')
    await one.remove(a)
    await expect(scope.withSigner(async (s) => s.address)).rejects.toBeInstanceOf(KeyNotFound)
  })

  test('ensureMeta never replaces an existing value', async () => {
    const p = new MemoryKeyPersistence()
    const first = await p.ensureMeta('wallet-salt', () => new Uint8Array([1]))
    expect(await p.ensureMeta('wallet-salt', () => new Uint8Array([2]))).toEqual(first)
    expect(await p.getMeta('wallet-salt')).toEqual(new Uint8Array([1]))
  })
})

describe('mechanisms', () => {
  function vault(answers: (string | null)[] | string = 'pw') {
    const persistence = new MemoryKeyPersistence()
    const asked: string[] = []
    const ask = async (p: string) => {
      asked.push(p)
      return typeof answers === 'string' ? answers : (answers.shift() ?? null)
    }
    const store = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask }), providers: [noneProvider({ persistence })] })
    return { store, persistence, asked }
  }

  test('none: generate and sign without asking', async () => {
    const persistence = new MemoryKeyPersistence()
    const provider = passphraseProvider({ persistence, ask: async () => { throw new Error('asked') } })
    const store = new BrowserKeyVault({ persistence, provider, providers: [noneProvider({ persistence })] })
    const a = await store.generate('none')
    store.lock()
    const sig = await sign(store, a)
    expect(await recoverMessageAddress({ message: 'hi', signature: sig })).toBe(a)
    expect(await store.mechanismOf(a)).toBe('none')
    expect((await persistence.getMeta('none-secret'))!.length).toBe(32)
  })

  test('each key opens with its own mechanism', async () => {
    const { store, asked } = vault()
    const n = await store.generate('none')
    const p = await store.generate()
    expect(await store.mechanismOf(p)).toBe('passphrase')
    store.lock()
    asked.length = 0
    await sign(store, n)
    expect(asked.length).toBe(0)
    await sign(store, p)
    expect(asked.length).toBe(1)
  })

  test('held-key check is per mechanism', async () => {
    const { store, persistence } = vault(['first', 'other'])
    await store.generate('none')
    await store.generate('passphrase')
    const before = await persistence.list()
    expect(await store.generate('passphrase').catch((e) => e)).toBeInstanceOf(WrongPassphrase)
    expect(await persistence.list()).toEqual(before)
  })

  test('firstPassphrase: no passphrase key held yet', async () => {
    const { store, persistence } = vault()
    expect(firstPassphrase([])).toBe(true)
    await store.generate('none')
    expect(firstPassphrase(await persistence.list())).toBe(true)
    await store.generate('passphrase')
    expect(firstPassphrase(await persistence.list())).toBe(false)
  })

  test('unknown mechanism → a readable error naming it', async () => {
    const { store, persistence } = vault()
    const a = await store.generate('none')
    const [e] = await persistence.list()
    await persistence.store({ ...e!, ref: { mechanism: 'passkey-prf', credentialId: 'x' } })
    store.lock()
    await expect(sign(store, a)).rejects.toThrow('passkey-prf')
    await expect(store.generate('passkey-prf')).rejects.toThrow('passkey-prf')
  })

  test('none key whose secret changed → readable error, not WrongPassphrase, opened once', async () => {
    const persistence = new MemoryKeyPersistence()
    const none = noneProvider({ persistence })
    let opened = 0
    const provider = { ...none, withUnlocked: (o: any, fn: any) => (opened++, none.withUnlocked(o, fn)) }
    const store = new BrowserKeyVault({ persistence, provider })
    const a = await store.generate()
    store.lock()
    ;(persistence as any).meta.set('none-secret', new Uint8Array(32))
    opened = 0
    const err = await sign(store, a).catch((e) => e)
    expect(err).not.toBeInstanceOf(WrongPassphrase)
    expect(err.message).toBe("This key couldn't be opened with its stored secret.")
    expect(opened).toBe(1)
  })

  test('importKey(k, "none") of a held key returns it with no prompt', async () => {
    const { store, asked } = vault()
    const pk = generatePrivateKey()
    const a = await store.importKey(pk, 'none')
    expect(await store.importKey(pk, 'none')).toBe(a)
    expect(await store.importKey(pk)).toBe(a)
    expect(asked).toEqual([])
    expect(await store.mechanismOf(a)).toBe('none')
    expect(await store.mechanismOf(privateKeyToAccount(generatePrivateKey()).address)).toBeUndefined()
  })
  test('reprotect none → passphrase → none keeps the address, createdAt and the cached signer; the key still signs', async () => {
    const { store, persistence, asked } = vault('pw')
    const a = await store.generate('none')
    const createdAt = (await persistence.list())[0]!.createdAt
    await store.reprotect(a, 'passphrase')
    expect(await store.mechanismOf(a)).toBe('passphrase')
    expect(asked.length).toBe(1)
    expect(await store.isOpen(a)).toBe(true) // cached signer kept
    store.lock()
    expect(await recoverMessageAddress({ message: 'hi', signature: await sign(store, a) })).toBe(a)
    await store.reprotect(a, 'none')
    expect(await store.mechanismOf(a)).toBe('none')
    expect(await store.list()).toEqual([a])
    expect((await persistence.list())[0]!.createdAt).toBe(createdAt)
    store.lock()
    asked.length = 0
    expect(await recoverMessageAddress({ message: 'hi', signature: await sign(store, a) })).toBe(a)
    expect(asked).toEqual([])
  })

  test('reprotect: a cancelled prompt (current or new) leaves the stored key unchanged', async () => {
    const { store, persistence } = vault(['pw', null, null])
    const p = await store.generate('passphrase')
    const n = await store.generate('none')
    const before = await persistence.list()
    await expect(store.reprotect(p, 'none')).rejects.toThrow('cancelled') // current unlock cancelled
    await expect(store.reprotect(n, 'passphrase')).rejects.toThrow('cancelled') // new mechanism cancelled
    expect(await persistence.list()).toEqual(before)
  })

  test('reprotect to passphrase must open the passphrase keys already held', async () => {
    const { store, persistence } = vault(['first', 'other'])
    await store.generate('passphrase')
    const n = await store.generate('none')
    const before = await persistence.list()
    expect(await store.reprotect(n, 'passphrase').catch((e) => e)).toBeInstanceOf(WrongPassphrase)
    expect(await persistence.list()).toEqual(before)
  })

  test('reprotect to the same mechanism or an unknown key', async () => {
    const { store, asked } = vault()
    const n = await store.generate('none')
    await store.reprotect(n, 'none')
    expect(asked).toEqual([])
    await expect(store.reprotect(privateKeyToAccount(generatePrivateKey()).address, 'none')).rejects.toBeInstanceOf(KeyNotFound)
  })
  test('reprotect never writes back a key removed (or reprotected) while its prompt was open', async () => {
    const persistence = new MemoryKeyPersistence()
    let during: (() => Promise<unknown>) | undefined
    const ask = async () => { await during?.(); during = undefined; return 'pw' }
    const store = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask }), providers: [noneProvider({ persistence })] })
    const a = await store.generate('none')
    during = () => persistence.remove(a)
    await expect(store.reprotect(a, 'passphrase')).rejects.toBeInstanceOf(KeyNotFound)
    expect(await persistence.list()).toEqual([])
    // the stored key changes while the new prompt is open (another tab re-encrypted it): this one fails, that one stays
    const b = await store.generate('none')
    let changed: StoredKey | undefined
    during = async () => { const [e] = await persistence.list(); changed = { ...e!, iv: new Uint8Array(12), encryptedPrivateKey: new Uint8Array(48) }; await persistence.store(changed) }
    await expect(store.reprotect(b, 'passphrase')).rejects.toBeInstanceOf(KeyNotFound)
    expect(await persistence.list()).toEqual([changed!])
    expect(await store.mechanismOf(b)).toBe('none')
  })
})
