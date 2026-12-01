import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, toBytes, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, prepareChain } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace } from '../src'
import { startWorker, wasm, sessionIn } from './harness'

// the current key (A) sends the bootstrap; B, held by a second wallet (standing in for a popup wallet), may be chosen to govern
const A = privateKeyToAccount(keccak256(toBytes('gov-a')))
// C: a second key in This browser's key store
const C = privateKeyToAccount(keccak256(toBytes('gov-c')))
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
let asks = 0
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => (asks++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
const other = memoryWallet()
const B = other.held
let revoked = 0
// the other wallet, counting revoked grants
const otherWallet = { ...other.wallet, grant: async (r: Parameters<typeof other.wallet.grant>[0]) => {
  const g = await other.wallet.grant(r)
  return { ...g, revoke: async () => { revoked++; return g.revoke() } }
} }
const open = async (me: Address = A.address) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'Laptop')
  wallets.register('other', otherWallet, 'Other wallet')
  return Workspace.open({ workerUrl: w.url, sessions: await sessionIn(wallets, me === B ? 'other' : 'this-browser', me), storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('gov-a')))
  await keys.importKey(keccak256(toBytes('gov-c')))
}, 120_000)
afterAll(() => w.stop())

test('a new chain is governed by a key in another wallet', async () => {
  const ws = await open()
  const { id } = await ws.createChain('gov', '', { wallet: 'other', key: B, name: 'Bee' })
  const admins = (await ws.keyGroups(id)).find((g) => g.name === 'admins')!
  expect(admins.keys.map((k) => [k.key, k.name, k.walletId, k.registered])).toEqual([[B, 'Bee', 'other', true]])
  expect((await ws.keyEntries(id)).map((e) => [e.key, e.name, e.walletId, e.publicKey, e.groups])).toEqual([[B, 'Bee', 'other', '', ['admins']]])
  expect((await ws.adminOf(id)).ok).toBe(false)
  expect((await (await open(B)).adminOf(id)).ok).toBe(true)
  // the one-off grant is revoked once it has signed
  expect(revoked).toBe(1)
})

test('cancel in the chosen wallet saves nothing', async () => {
  const ws = await open()
  const before = ws.chains()
  other.answer('deny')
  try {
    await expect(ws.createChain('nope', '', { wallet: 'other', key: B, name: 'Bee' })).rejects.toThrow('denied')
  } finally { other.answer('approve') }
  expect(ws.chains()).toEqual(before)
  expect((await open()).chains()).toEqual(before)
})

test('by default the current key governs, its entry named after its wallet, with its public key', async () => {
  const ws = await open()
  const { id } = await ws.createChain('mine', '')
  const admins = (await ws.keyGroups(id)).find((g) => g.name === 'admins')!
  expect(admins.keys.map((k) => [k.key, k.name, k.walletId])).toEqual([[A.address, 'Laptop', 'this-browser']])
  expect((await ws.keyEntries(id))[0]!.publicKey).toBe(A.publicKey)
  expect((await ws.adminOf(id)).ok).toBe(true)
})

test('governed by another key This browser holds: the current key sends, the governor signs its entry through its wallet', async () => {
  const ws = await open()
  keys.lock()
  await (await keys.resolve(A.address, 'sign in')).withSigner(async () => {}) // the current key unlocked; C still locked
  asks = 0
  const { id } = await ws.createChain('spare', '', { wallet: 'this-browser', key: C.address, name: 'Spare' })
  expect(asks).toBe(1)
  const admins = (await ws.keyGroups(id)).find((g) => g.name === 'admins')!
  expect(admins.keys.map((k) => [k.key, k.name, k.walletId])).toEqual([[C.address, 'Spare', 'this-browser']])
  expect((await ws.keyEntries(id))[0]!.publicKey).toBe('')
  expect((await ws.adminOf(id)).ok).toBe(false)
  expect(ws.chains().find((c) => c.id === id)!.by).toBe(A.address)
})

test('the governor as the current key: it sends the setup and signs its own entry, one unlock', async () => {
  const ws = await open(C.address)
  keys.lock()
  asks = 0
  const { id } = await ws.createChain('solo', '', { wallet: 'this-browser', key: C.address, name: 'Solo' })
  expect(asks).toBe(1)
  const admins = (await ws.keyGroups(id)).find((g) => g.name === 'admins')!
  expect(admins.keys.map((k) => k.key)).toEqual([C.address])
  expect((await ws.adminOf(id)).ok).toBe(true)
})
test('a wallet not set up here is refused before any prompt', async () => {
  const ws = await open()
  const before = ws.chains()
  keys.lock()
  asks = 0
  await expect(ws.createChain('nope', '', { wallet: 'nowhere', key: C.address, name: 'C' })).rejects.toThrow('No wallet "nowhere" is set up in this app.')
  expect(asks).toBe(0)
  expect(ws.chains()).toEqual(before)
})

test('setupChain registers the current key under its wallet and that wallet\'s label', async () => {
  const ws = await open()
  const { dump, aliases } = await prepareChain(A)
  const local = crypto.randomUUID()
  await storage.save({ id: local, name: 'unbundled', desc: '', createdAt: Date.now(), status: 'local', by: A.address, aliases, dump })
  const id = (await (await open()).deploy(local, { code: await w.issue() })).id
  await ws.setupChain(id)
  const admins = (await ws.keyGroups(id)).find((g) => g.name === 'admins')!
  expect(admins.keys.map((k) => [k.key, k.name, k.walletId])).toEqual([[A.address, 'Laptop', 'this-browser']])
})
