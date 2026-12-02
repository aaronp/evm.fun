import { expect, test } from 'bun:test'
import { type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { WalletError, type GrantRequest, type Payload } from '@mychain/signer'
import { conformance } from '@mychain/signer/conformance'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '../../keys/src'
import { localWallet, type Decision, type LocalPolicy } from '../src'

async function setup(mode: 'wallet' | 'session', policy: 'auto' | 'confirm' = 'auto', confirm = async () => true, store?: Storage, shared?: { ks: BrowserKeyVault; held: Address }) {
  const persistence = new MemoryKeyPersistence()
  const ks = shared?.ks ?? new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
  const held = shared?.held ?? await ks.generate()
  let next: 'approve' | 'deny' = 'approve'
  let decides = 0
  const p: LocalPolicy = {
    async decide(_r, h): Promise<Decision> { decides++; return next === 'deny' ? 'deny' : { key: h[0]!, mode, policy } },
    confirm: async () => confirm(),
  }
  let ui: 'ok' | 'cancel' = 'ok'
  const keys = { generate: () => ks.generate(), import: async () => ui === 'ok' ? ks.importKey(generatePrivateKey()) : null }
  return { ks, held, wallet: localWallet(ks, p, store, keys), importUi: (a: 'ok' | 'cancel') => { ui = a }, answer: (n: 'approve' | 'deny') => { next = n }, decides: () => decides }
}

conformance('local', () => setup('wallet'))
conformance('local (session)', () => setup('session'))

const random = (): Address => privateKeyToAddress(generatePrivateKey())
const req = (keys: Address[]): GrantRequest => ({ chain: 'c', chainId: 1, salt: generatePrivateKey(), contract: random(), functions: ['0x12345678'], session: random(), purpose: 'p', keys, origin: 'https://a' })
const action = (r: GrantRequest): Payload => ({ kind: 'typed', typedData: {
  domain: { name: 'X', version: '1', chainId: r.chainId, verifyingContract: r.contract, salt: r.salt },
  types: { Action: [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] }, primaryType: 'Action',
  message: { data: '0x12345678ab' as Hex, nonce: generatePrivateKey(), deadline: 99999999999 } } })

const mapStore = () => {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) } as Storage
}

test('local: a remembered grant skips decide, also in a new wallet over the same storage', async () => {
  const store = mapStore()
  const h = await setup('wallet', 'auto', async () => true, store)
  const r = req([h.held])
  await h.wallet.grant(r)
  await h.wallet.grant(r)
  expect(h.decides()).toBe(1)
  const h2 = await setup('wallet', 'auto', async () => true, store, h)
  await h2.wallet.grant(r)
  expect(h2.decides()).toBe(0)
  await h2.wallet.grant({ ...r, salt: generatePrivateKey() }) // a different scope asks again
  expect(h2.decides()).toBe(1)
})

test('local: revoke forgets the grant and refuses earlier signers', async () => {
  const h = await setup('wallet', 'auto', async () => true, mapStore())
  const r = req([h.held])
  const g = await h.wallet.grant(r)
  const signer = g.signer()
  await g.revoke()
  const e = await signer.sign(action(r), 'p').then(() => undefined, (e: unknown) => e)
  expect((e as WalletError).code).toBe('revoked')
  const g2 = await h.wallet.grant(r)
  expect(h.decides()).toBe(2)
  expect(await g2.signer().sign(action(r), 'p')).toMatch(/^0x[0-9a-fA-F]{130}$/)
  expect(((await signer.sign(action(r), 'p').then(() => undefined, (e: unknown) => e)) as WalletError).code).toBe('revoked')
})

test('local: the same grant handed out again survives a revoke of the older handle; revoking the latest revokes both', async () => {
  const h = await setup('wallet', 'auto', async () => true, mapStore())
  const r = req([h.held])
  const old = await h.wallet.grant(r)
  const again = await h.wallet.grant(r)
  await old.revoke()
  expect(((await old.signer().sign(action(r), 'p').then(() => undefined, (e: unknown) => e)) as WalletError).code).toBe('revoked')
  expect(await again.signer().sign(action(r), 'p')).toMatch(/^0x[0-9a-fA-F]{130}$/)
  expect(h.decides()).toBe(1) // still remembered
  const signer = old.signer()
  await again.revoke()
  expect(((await again.signer().sign(action(r), 'p').then(() => undefined, (e: unknown) => e)) as WalletError).code).toBe('revoked')
  expect(((await signer.sign(action(r), 'p').then(() => undefined, (e: unknown) => e)) as WalletError).code).toBe('revoked')
})

test('local: confirm returning false rejects denied', async () => {
  const h = await setup('wallet', 'confirm', async () => false)
  const r = req([h.held])
  const g = await h.wallet.grant(r)
  const e = await g.signer().sign(action(r), 'p').then(() => undefined, (e: unknown) => e)
  expect(e).toBeInstanceOf(WalletError)
  expect((e as WalletError).code).toBe('denied')
})

test('local: confirm returning true signs', async () => {
  const h = await setup('wallet', 'confirm')
  const r = req([h.held])
  expect(await (await h.wallet.grant(r)).signer().sign(action(r), 'p')).toMatch(/^0x[0-9a-fA-F]{130}$/)
})

test('local: a session-mode decision for a request without a Session rejects denied, nothing remembered', async () => {
  const h = await setup('session')
  const { session: _s, ...r } = req([h.held])
  const e = await h.wallet.grant(r).then(() => undefined, (e: unknown) => e)
  expect(e).toBeInstanceOf(WalletError)
  expect(e).toMatchObject({ code: 'denied', message: 'Session mode needs a Session contract.' })
  await h.wallet.grant(r).catch(() => {})
  expect(h.decides()).toBe(2)
})

test('local: importing a held key lists it once', async () => {
  const persistence = new MemoryKeyPersistence()
  const ks = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
  const k = generatePrivateKey()
  const w = localWallet(ks, { decide: async () => 'deny', confirm: async () => false }, undefined, { import: () => ks.importKey(k) })
  const a = await w.store!.import()
  const b = await w.store!.import()
  expect(b.address).toBe(a.address)
  expect((await w.keys()).filter(x => x.address === a.address).length).toBe(1)
})

test('local: without keys there is neither generator nor store', async () => {
  const h = await setup('wallet')
  const w = localWallet(h.ks, { decide: async () => 'deny', confirm: async () => false })
  expect(w.generator).toBeUndefined()
  expect(w.store).toBeUndefined()
})

test('local: a generate or import screen that returns null is denied', async () => {
  const h = await setup('wallet')
  const w = localWallet(h.ks, { decide: async () => 'deny', confirm: async () => false }, undefined, { generate: async () => null, import: async () => null })
  expect(await w.generator!.generate({ algorithm: 'secp256k1' }).catch(e => (e as WalletError).code)).toBe('denied')
  expect(await w.store!.import().catch(e => (e as WalletError).code)).toBe('denied')
  expect(await w.generator!.generate({ algorithm: 'ed25519' as never }).catch(e => (e as WalletError).code)).toBe('unavailable')
})

test('local: keys() carries the label the host gives', async () => {
  const h = await setup('wallet')
  const other = random()
  const ks = { list: async () => [h.held, other], resolve: h.ks.resolve.bind(h.ks) }
  const w = localWallet(ks, { decide: async () => 'deny', confirm: async () => false }, undefined, { label: async a => a === h.held ? 'Passkey' : undefined })
  expect(await w.keys()).toEqual([{ address: h.held, label: 'Passkey' }, { address: other }])
  expect(w.generator).toBeUndefined()
  expect(w.store).toBeUndefined()
})

test('local: a remembered grant without deploy does not answer one asking for deploy', async () => {
  const h = await setup('wallet', 'auto', async () => true, mapStore())
  const r = req([h.held])
  await h.wallet.grant(r)
  const g = await h.wallet.grant({ ...r, deploy: true })
  expect(h.decides()).toBe(2)
  expect(g.scope.deploy).toBe(true)
})

test('local: confirm is shown the transaction or request it signs', async () => {
  const seen: Payload[] = []
  const persistence = new MemoryKeyPersistence()
  const ks = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
  const held = await ks.generate()
  const w = localWallet(ks, { decide: async (_r, h) => ({ key: h[0]!, mode: 'wallet', policy: 'confirm' }), confirm: async (_r, p) => { seen.push(p); return true } })
  const r = req([held])
  const s = (await w.grant(r)).signer()
  const tx: Payload = { kind: 'transaction', tx: { chainId: r.chainId, nonce: 0, to: r.contract as Address, data: '0x12345678', gas: '21000' } }
  // a narrow grant's request carries its body (here empty, as a GET's)
  const rq: Payload = { kind: 'request', request: { method: 'GET', target: '/chains/c/nonce', bodySha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', ts: '1', nonce: 'n', body: '' } }
  await s.sign(tx, 'p')
  await s.sign(rq, 'p')
  expect(seen).toEqual([tx, rq])
})
