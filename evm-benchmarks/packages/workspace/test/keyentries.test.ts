import { afterAll, beforeAll, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, toHex, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyEntries, KeyGroup, Policy } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider, type KeyVault } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { createNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { MemoryWorkspaceStorage, PREDATES, Workspace, formatRecipe, sha256Hex } from '../src'
import old from './fixtures/KeyGroup-pre38.json'
import { startWorker, wasm } from './harness'

const A = privateKeyToAccount(keccak256(toBytes('ke-a')))
const X = privateKeyToAccount(keccak256(toBytes('ke-x'))).address
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const storage = new MemoryWorkspaceStorage()
const open = (k: KeyVault = keys) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser')
  return Workspace.open({ workerUrl: w.url, keys: k, me: A.address, storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const builtin = async (name: string, k: { abi: Abi; bytecode: Hex }, id: string, args: unknown[]) =>
  ({ name, abi: k.abi, bytecode: k.bytecode, args, recipe: formatRecipe({ kind: 'builtin', id, sha256: await sha256Hex(hexToBytes(k.bytecode)) }) })
/** A local chain record saved as before plan 38: a fresh genesis, no contracts. */
const bare = async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  const dump = await node.dumpState()
  await node.dispose()
  const id = crypto.randomUUID()
  await storage.save({ id, name: 'bare', desc: '', createdAt: Date.now(), status: 'local', dump })
  return id
}
const admins = async (ws: Workspace, id: string) => (await ws.keyGroups(id)).find((g) => g.name === 'admins')!

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('ke-a')))
}, 120_000)
afterAll(() => w.stop())

test('a new local chain has admins, policy and keys, my key registered', async () => {
  const ws = await open()
  const { id } = await ws.createChain('ke', '')
  expect((await ws.contracts(id)).map((c) => c.name)).toEqual(['admins', 'policy', 'keys'])
  expect(await ws.chainSetup(id)).toBe('ready')
  expect((await admins(ws, id)).keys).toEqual([{ key: A.address, algorithm: 'secp256k1', name: 'This browser', signingUrl: 'this-browser', walletId: 'this-browser', addedAt: expect.any(Number), registered: true }])
  const keysAt = (await ws.contracts(id)).find((c) => c.name === 'keys')!.address
  expect(((await ws.read(id, keysAt, KeyEntries.abi, 'entry', [A.address])) as { publicKey: Hex }).publicKey).toBe(A.publicKey)
})

test('create is all or nothing', async () => {
  const cancelled = Object.assign(Object.create(keys), { resolve: async () => { throw new Error('cancelled') } }) as KeyVault
  const ws = await open(cancelled)
  const before = ws.chains()
  await expect(ws.createChain('nope', '')).rejects.toThrow('cancelled')
  expect(ws.chains()).toEqual(before)
  expect((await open()).chains()).toEqual(before)
})

test('setupChain resumes', async () => {
  const ws = await open()
  const id = (await ws.deploy(await bare(), { code: await w.issue() })).id
  expect(await ws.chainSetup(id)).toBe('missing')
  // interrupted after `policy`, before the rule
  const g = await ws.install(id, await builtin('admins', KeyGroup, 'key-group', [A.address, salt()]))
  await ws.install(id, await builtin('policy', Policy, 'policy', [A.address, salt()]))
  expect(await ws.chainSetup(id)).toBe('missing')
  await ws.setupChain(id)
  const cs = await ws.contracts(id)
  expect(cs.map((c) => c.name)).toEqual(['admins', 'policy', 'keys'])
  expect(cs[0]!.address).toBe(g.address)
  expect(await ws.chainSetup(id)).toBe('ready')
  expect((await admins(ws, id)).keys).toMatchObject([{ key: A.address, name: 'This browser', walletId: 'this-browser', registered: true }])
  await ws.setupChain(id) // done: a no-op
  expect((await ws.contracts(id)).filter((c) => c.name === 'policy')).toHaveLength(1)
})

test('unregistered keys read without errors', async () => {
  const ws = await open()
  const unregistered = { algorithm: '', name: 'unregistered', signingUrl: '', walletId: '', registered: false }
  // a key in a group with no entry
  const { id } = await ws.createChain('ke2', '')
  const t = await ws.createKeyGroup(id, 'team', { raw: X, name: 'x', wallet: '' })
  expect(t.keys).toEqual([{ key: X, ...unregistered, addedAt: expect.any(Number) }])
  // an entry removed while its key is in a group
  const keysAt = (await ws.contracts(id)).find((c) => c.name === 'keys')!.address
  await ws.write(id, keysAt, KeyEntries.abi, 'remove', [A.address])
  expect((await admins(ws, id)).keys).toEqual([{ key: A.address, ...unregistered, addedAt: expect.any(Number) }])
  // a cloud chain without the bundle
  const bareId = (await ws.deploy(await bare(), { code: await w.issue() })).id
  await ws.install(bareId, await builtin('team', KeyGroup, 'key-group', [X, salt()]))
  expect(await ws.chainSetup(bareId)).toBe('missing')
  expect((await ws.keyGroups(bareId)).map((g) => g.keys)).toEqual([[{ key: X, ...unregistered, addedAt: expect.any(Number) }]])
})

test('an old chain says so', async () => {
  const ws = await open()
  const id = await bare()
  await ws.install(id, await builtin('team', old as { abi: Abi; bytecode: Hex }, 'key-group', [A.address, 'secp256k1', 'Laptop', '', salt()]))
  expect(await ws.chainSetup(id)).toBe('old')
  await expect(ws.keyGroups(id)).rejects.toThrow(PREDATES)
})

test('local chains can act', async () => {
  const ws = await open()
  const { id } = await ws.createChain('ke3', '')
  const before = ws.chains().find((c) => c.id === id)!.dump
  await ws.addKey(id, X, 'x', '', 'ignored', (await admins(ws, id)).address)
  expect(ws.chains().find((c) => c.id === id)!.dump).not.toEqual(before)
  expect((await admins(ws, id)).keys.map((k) => k.key)).toEqual([A.address, X])
})
