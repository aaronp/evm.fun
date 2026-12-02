import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, toBytes, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace } from '../src'
import { startWorker, wasm, sessionOf } from './harness'

const A = privateKeyToAccount(keccak256(toBytes('kg-a')))
const X = (n: number) => privateKeyToAccount(keccak256(toBytes(`kg-x${n}`))).address
let w: Awaited<ReturnType<typeof startWorker>>
let ws: Workspace
let id: string
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const auto = { decide: async (_r: unknown, held: Hex[]) => ({ key: held[0]!, mode: 'wallet' as const, policy: 'auto' as const }), confirm: async () => true }
// `team`'s first key is held by the team wallet (its entry says so); A (this browser's key, in `me`) by the local one
const team = memoryWallet()
const sent = () => w.as(A).nonce(id)
const group = async (name: string) => (await ws.keyGroups(id)).find((g) => g.name === name)

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('kg-a')))
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, auto), 'This browser')
  wallets.register('teamw', team.wallet, 'Team wallet')
  ws = await Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, A.address), storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
  id = (await ws.deploy((await ws.createChain('kg', '')).id, { code: await w.issue() })).id
  await ws.setupIdentity(id)
}, 120_000)
afterAll(() => w.stop())

test('lists key groups, me first', async () => {
  const t = await ws.createKeyGroup(id, 'team', { raw: team.held, name: 't1', wallet: 'teamw' })
  const gs = await ws.keyGroups(id)
  expect(gs.map((g) => g.name)).toEqual(['me', 'admins', 'team'])
  expect(gs[2]).toEqual(t)
  expect(gs[0]!.keys.map((k) => [k.key, k.name])).toEqual([[A.address, 'This browser']])
  // create registers its first key (I'm in admins), in the same submit as the creation
  expect(t.keys.map((k) => [k.key, k.name, k.walletId])).toEqual([[team.held, 't1', 'teamw']])
})

test('create refuses a taken or bad name before deploying', async () => {
  const n = (await ws.contracts(id)).length, s = await sent()
  await expect(ws.createKeyGroup(id, 'team', { raw: team.held, name: 't1', wallet: 'teamw' })).rejects.toThrow('name taken')
  await expect(ws.createKeyGroup(id, 'Bad Name', { raw: team.held, name: 't1', wallet: 'teamw' })).rejects.toThrow('bad name')
  expect((await ws.contracts(id)).length).toBe(n)
  expect(await sent()).toBe(s)
})

test('a group is changed by its own members', async () => {
  const t = (await group('team'))!
  let n = await sent()
  // A is only in `me`, and the default wallet holds only A
  await expect(ws.addKey(id, X(1), 'x1', 'teamw', undefined, t.address)).rejects.toThrow('No key on this chain is held by This browser.')
  expect(await sent()).toBe(n)
  expect(await ws.signers(id, t.address)).toEqual([{ id: 'teamw', label: 'Team wallet' }])
  await ws.addKey(id, X(1), 'x1', 'teamw', 'teamw', t.address)
  expect(await sent()).toBe(n + 1)
  expect((await group('team'))!.keys.find((k) => k.key === X(1))).toMatchObject({ registered: false })
  expect((await group('me'))!.keys.map((k) => k.key)).toEqual([A.address])
  n = await sent()
  await ws.removeKey(id, X(1), 'teamw', t.address)
  expect(await sent()).toBe(n + 1)
  expect((await group('team'))!.keys.map((k) => k.key)).toEqual([team.held])
})

test('roles only for me', async () => {
  const t = (await group('team'))!
  let n = await sent()
  await ws.addKey(id, X(3), 'x3', '', 'teamw', t.address)
  expect(await sent()).toBe(n + 1) // the act only: no ChainAccess call
  n = await sent()
  await ws.addKey(id, X(2), 'x2', '')
  expect(await sent()).toBe(n + 3) // `me`: X(2)'s register (A is in admins), the act and its role call
  expect((await group('me'))!.keys.find((k) => k.key === X(2))).toMatchObject({ name: 'x2', registered: true })
  await ws.registerKey(id, X(5), 'x5', '')
  n = await sent()
  await ws.addKey(id, X(5), 'other', '')
  expect(await sent()).toBe(n + 2) // it has an entry: no register
  expect((await group('me'))!.keys.find((k) => k.key === X(5))).toMatchObject({ name: 'x5' })
})

test('a name or address that is not a key group is refused, nothing sent', async () => {
  const n = await sent()
  await expect(ws.removeKeyGroup(id, 'nope')).rejects.toThrow('no such key group')
  const v = await ws.identity(id)
  if (!v || v === 'unsupported') throw new Error('no identity')
  await expect(ws.addKey(id, X(4), 'x4', '', undefined, v.profile)).rejects.toThrow('no such key group')
  expect(await sent()).toBe(n)
})

test('remove a group', async () => {
  await expect(ws.removeKeyGroup(id, 'me')).rejects.toThrow('me can\'t be removed')
  // the chain rule's group: unlisting it would leave Set up this chain unable to repair the bootstrap
  await expect(ws.removeKeyGroup(id, 'profile')).rejects.toThrow('profile can\'t be removed')
  await expect(ws.removeKeyGroup(id, 'admins')).rejects.toThrow('admins can\'t be removed')
  await ws.removeKeyGroup(id, 'team')
  expect((await ws.keyGroups(id)).map((g) => g.name)).toEqual(['me', 'admins'])
})

test('a key recorded with a wallet no longer registered (manual) is offered, and signs, through the default wallet', async () => {
  const K = privateKeyToAccount(keccak256(toBytes('kg-manual')))
  await keys.importKey(keccak256(toBytes('kg-manual'))) // held by This browser's vault
  const g = await ws.createKeyGroup(id, 'legacy', { raw: K.address, name: 'pasted', wallet: 'manual' })
  expect(g.keys.map((k) => [k.key, k.walletId])).toEqual([[K.address, 'manual']])
  expect(ws.walletOf(g.keys[0]!)).toBe('this-browser')
  expect(await ws.signers(id, g.address)).toEqual([{ id: 'this-browser', label: 'This browser' }])
  const n = await sent()
  await ws.addKey(id, X(7), 'x7', 'teamw', undefined, g.address)
  expect(await sent()).toBe(n + 1)
  expect((await group('legacy'))!.keys.map((k) => k.key)).toContain(X(7))
})
