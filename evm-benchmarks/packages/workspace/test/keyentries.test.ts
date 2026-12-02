import { afterAll, beforeAll, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, toHex, zeroAddress, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyEntries, KeyGroup, Policy } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider, type KeyVault } from '@evmb/keys'
import { MemoryFollowerStore, prepareChain } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { createNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { MemoryWorkspaceStorage, PREDATES, Workspace, formatRecipe, sha256Hex } from '../src'
import old from './fixtures/KeyGroup-pre38.json'
import { startWorker, wasm, sessionOf } from './harness'

const A = privateKeyToAccount(keccak256(toBytes('ke-a')))
const X = privateKeyToAccount(keccak256(toBytes('ke-x'))).address
const Y = privateKeyToAccount(keccak256(toBytes('ke-y')))
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const storage = new MemoryWorkspaceStorage()
const open = async (k: KeyVault = keys) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser')
  return Workspace.open({ workerUrl: w.url, sessions: await sessionOf(k, A.address), storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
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
/** A local chain with only ChainAccess and Aliases (A their admin), none of the bundle: deployable. */
const unbundled = async () => {
  const { dump, aliases } = await prepareChain(A)
  const id = crypto.randomUUID()
  await storage.save({ id, name: 'unbundled', desc: '', createdAt: Date.now(), status: 'local', by: A.address, aliases, dump })
  return id
}
/** The index a test's KeyGroup on `id` reports to: the chain's Aliases (a bare chain has none yet: no index). */
const index = (ws: Workspace, id: string) => ws.chains().find((c) => c.id === id)?.aliases ?? zeroAddress
const admins = async (ws: Workspace, id: string) => (await ws.keyGroups(id)).find((g) => g.name === 'admins')!

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('ke-a')))
}, 120_000)
afterAll(() => w.stop())

test('a new local chain has admins, policy and keys, my key registered', async () => {
  const ws = await open()
  const { id } = await ws.createChain('ke', '')
  expect((await ws.contracts(id)).map((c) => c.name)).toEqual(['aliases', 'admins', 'policy', 'keys'])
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
  const id = (await ws.deploy(await unbundled(), { code: await w.issue() })).id
  expect(await ws.chainSetup(id)).toBe('missing')
  // interrupted after `policy`, before the rule
  const g = await ws.install(id, await builtin('admins', KeyGroup, 'key-group', [A.address, salt(), index(ws, id)]))
  await ws.install(id, await builtin('policy', Policy, 'policy', [A.address, salt()]))
  expect(await ws.chainSetup(id)).toBe('missing')
  // a cancelled signature sends nothing: the rule goes with my registration, so the chain isn't `ready` without it
  const cancelling = Object.assign(Object.create(keys), {
    resolve: async (a: Hex, p: string) => {
      const r = await keys.resolve(a, p)
      return { ...r, withSigner: (fn: (s: unknown) => Promise<unknown>) => r.withSigner((s) => fn({ ...s, signTransaction: () => Promise.reject(new Error('cancelled')) })) }
    },
  }) as KeyVault
  await expect((await open(cancelling)).setupChain(id)).rejects.toThrow('cancelled')
  expect(await ws.chainSetup(id)).toBe('missing')
  await ws.setupChain(id)
  const cs = await ws.contracts(id)
  expect(cs.map((c) => c.name)).toEqual(['aliases', 'admins', 'policy', 'keys'])
  expect(cs[1]!.address).toBe(g.address)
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
  await ws.install(id, await builtin('team', KeyGroup, 'key-group', [X, salt(), index(ws, id)]))
  expect((await ws.keyGroups(id)).find((g) => g.name === 'team')!.keys).toEqual([{ key: X, ...unregistered, addedAt: expect.any(Number) }])
  // an entry removed while its key is in a group
  const keysAt = (await ws.contracts(id)).find((c) => c.name === 'keys')!.address
  await ws.write(id, keysAt, KeyEntries.abi, 'remove', [A.address])
  expect((await admins(ws, id)).keys).toEqual([{ key: A.address, ...unregistered, addedAt: expect.any(Number) }])
  // a cloud chain without the bundle
  const bareId = (await ws.deploy(await unbundled(), { code: await w.issue() })).id
  await ws.install(bareId, await builtin('team', KeyGroup, 'key-group', [X, salt(), index(ws, bareId)]))
  expect(await ws.chainSetup(bareId)).toBe('missing')
  expect((await ws.keyGroups(bareId)).map((g) => g.keys)).toEqual([[{ key: X, ...unregistered, addedAt: expect.any(Number) }]])
})

test('an old chain says so', async () => {
  const ws = await open()
  const id = await bare()
  await ws.install(id, await builtin('team', old as { abi: Abi; bytecode: Hex }, 'key-group', [A.address, 'secp256k1', 'Laptop', '', salt()]))
  expect(await ws.chainSetup(id)).toBe('old')
  await expect(ws.keyGroups(id)).rejects.toThrow(PREDATES)
  await expect(ws.setupChain(id)).rejects.toThrow(PREDATES)
  expect((await ws.contracts(id)).map((c) => c.name)).toEqual(['aliases', 'team'])
})

test('a contract named keys that is not Key Entries is not read as one', async () => {
  const ws = await open()
  const id = await bare()
  await ws.install(id, await builtin('team', KeyGroup, 'key-group', [X, salt(), index(ws, id)]))
  await ws.install(id, await builtin('keys', Policy, 'policy', [A.address, salt()]))
  expect((await ws.keyGroups(id))[0]!.keys).toMatchObject([{ key: X, registered: false }])
  expect(await ws.keyEntries(id)).toEqual([])
  expect(await ws.chainSetup(id)).toBe('missing')
})

test('a create that reverts says why', async () => {
  // the vault's signer signs Actions as another key: my entry's register reverts
  const lying = Object.assign(Object.create(keys), {
    resolve: async (a: Hex, p: string) => {
      const r = await keys.resolve(a, p)
      return { ...r, withSigner: (fn: (s: unknown) => Promise<unknown>) => r.withSigner((s) => fn({ ...s, signTypedData: Y.signTypedData })) }
    },
  }) as KeyVault
  const ws = await open(lying)
  const before = ws.chains()
  await expect(ws.createChain('liar', '')).rejects.toThrow('not allowed')
  expect(ws.chains()).toEqual(before)
})

test('register by address or public key, update, remove; entries list their groups', async () => {
  const ws = await open()
  const { id } = await ws.createChain('ke4', '')
  const keysAt = (await ws.contracts(id)).find((c) => c.name === 'keys')!.address
  await ws.install(id, await builtin('team', KeyGroup, 'key-group', [X, salt(), index(ws, id)]))
  await ws.registerKey(id, X, 'Laptop', 'w1')
  await ws.registerKey(id, Y.publicKey, 'Phone', '')
  await expect(ws.registerKey(id, 'nope', 'n', '')).rejects.toThrow('bad key')
  await expect(ws.registerKey(id, X, 'again', '')).rejects.toThrow('key exists')
  const entry = { algorithm: 'secp256k1', addedAt: expect.any(Number) }
  expect(await ws.keyEntries(id)).toEqual([
    { key: A.address, publicKey: A.publicKey, name: 'This browser', walletId: 'this-browser', groups: ['admins'], ...entry },
    { key: X, publicKey: '', name: 'Laptop', walletId: 'w1', groups: ['team'], ...entry },
    { key: Y.address, publicKey: Y.publicKey, name: 'Phone', walletId: '', groups: [], ...entry },
  ])
  await ws.updateKeyEntry(id, X, 'Desk', 'w2')
  expect((await ws.keyEntries(id)).find((e) => e.key === X)).toMatchObject({ name: 'Desk', walletId: 'w2' })
  await ws.removeKeyEntry(id, Y.address)
  await expect(ws.removeKeyEntry(id, Y.address)).rejects.toThrow('no such key')
  expect((await ws.keyEntries(id)).map((e) => e.key)).toEqual([A.address, X])
  // a public key that isn't its key's: refused before sending, nothing saved
  const dump = ws.chains().find((c) => c.id === id)!.dump
  await expect(ws.write(id, keysAt, KeyEntries.abi, 'register', [Y.address, A.publicKey, 'secp256k1', 'y', ''])).rejects.toThrow('bad public key')
  expect(ws.chains().find((c) => c.id === id)!.dump).toEqual(dump)
})

test('who may sign for keys follows the policy: admins, not a key only in me', async () => {
  const ws = await open()
  const { id } = await ws.createChain('ke5', '')
  const cs = await ws.contracts(id)
  await ws.install(id, await builtin('me', KeyGroup, 'key-group', [X, salt(), index(ws, id)]))
  const team = await ws.install(id, await builtin('team', KeyGroup, 'key-group', [Y.address, salt(), index(ws, id)]))
  expect((await ws.eligible(id, cs.find((c) => c.name === 'keys')!.address, '')).map((k) => k.key)).toEqual([A.address])
  expect((await ws.eligible(id, cs.find((c) => c.name === 'policy')!.address, '')).map((k) => k.key)).toEqual([A.address])
  // a key group still governs itself
  expect((await ws.eligible(id, team.address, '')).map((k) => k.key)).toEqual([Y.address])
  // a rule that resolves to no listed group: nobody, never me's keys
  const [policy, keysAt] = ['policy', 'keys'].map((n) => cs.find((c) => c.name === n)!.address)
  await ws.write(id, policy!, Policy.abi, 'setRule', [keysAt, keccak256(toHex('mychain.write')).slice(0, 10), X])
  expect(await ws.eligible(id, keysAt!, '')).toEqual([])
})

test('adding a key or creating a group registers a key with no entry', async () => {
  const ws = await open()
  const { id } = await ws.createChain('ke6', '')
  await ws.addKey(id, Y.publicKey, 'Phone', 'w1', undefined, (await admins(ws, id)).address)
  expect((await ws.keyEntries(id)).find((e) => e.key === Y.address)).toMatchObject({ publicKey: Y.publicKey, name: 'Phone', walletId: 'w1', groups: ['admins'] })
  const t = await ws.createKeyGroup(id, 'team', { raw: X, name: 'x', wallet: 'w2' })
  expect(t.keys).toMatchObject([{ key: X, name: 'x', walletId: 'w2', registered: true }])
  // a key in admins with an entry: added without a register (a register would revert `key exists`)
  const crew = await ws.createKeyGroup(id, 'crew', { raw: A.address, name: 'ignored', wallet: '' })
  await ws.addKey(id, Y.address, 'other', '', undefined, crew.address)
  expect((await ws.keyEntries(id)).find((e) => e.key === Y.address)).toMatchObject({ name: 'Phone', groups: ['admins', 'crew'] })
  expect((await ws.keyEntries(id)).find((e) => e.key === A.address)).toMatchObject({ name: 'This browser' })
})

test('local chains can act', async () => {
  const ws = await open()
  const { id } = await ws.createChain('ke3', '')
  const before = ws.chains().find((c) => c.id === id)!.dump
  await expect(ws.addKey(id, X, 'x', '', 'nope', (await admins(ws, id)).address)).rejects.toThrow('No wallet "nope" is set up in this app.')
  await ws.addKey(id, X, 'x', '', undefined, (await admins(ws, id)).address)
  expect(ws.chains().find((c) => c.id === id)!.dump).not.toEqual(before)
  expect((await admins(ws, id)).keys.map((k) => k.key)).toEqual([A.address, X])
})
