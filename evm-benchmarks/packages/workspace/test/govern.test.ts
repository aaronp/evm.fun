import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, toBytes, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace } from '../src'
import { startWorker, wasm } from './harness'

// "You" (A) sends the bootstrap; B, held by a second wallet (standing in for a popup wallet), may be chosen to govern
const A = privateKeyToAccount(keccak256(toBytes('gov-a')))
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const storage = new MemoryWorkspaceStorage()
const other = memoryWallet()
const B = other.held
const open = (me: Address = A.address) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'Laptop')
  wallets.register('other', other.wallet, 'Other wallet')
  return Workspace.open({ workerUrl: w.url, keys, me, storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('gov-a')))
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

test('by default "You" governs, its entry named after the default wallet', async () => {
  const ws = await open()
  const { id } = await ws.createChain('mine', '')
  const admins = (await ws.keyGroups(id)).find((g) => g.name === 'admins')!
  expect(admins.keys.map((k) => [k.key, k.name, k.walletId])).toEqual([[A.address, 'Laptop', 'this-browser']])
  expect((await ws.keyEntries(id))[0]!.publicKey).toBe(A.publicKey)
  expect((await ws.adminOf(id)).ok).toBe(true)
})
