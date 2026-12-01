// Who may install, deploy, retry: the chain's ChainAccess (isAdmin), never the recorded creator.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { Aliases, ChainAccess, MintableToken } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { Follower, MemoryFollowerStore } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace, formatRecipe, sha256Hex, type ChainRecord } from '../src'
import { startWorker, wasm, sessionOf } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('ad-a'), B = acct('ad-b')
let w: Awaited<ReturnType<typeof startWorker>>
let prompts = 0
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => (prompts++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
// key-group actions sign through a wallet on every chain: this store's keys, without asking
const wallets = () => { const ws = createWallets(); ws.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true })); return ws }
const open = async (me: Address) => Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, me), storage, wasm, followerStore: new MemoryFollowerStore(), wallets: wallets(), defaultWallet: 'this-browser' })
let recipe: string
const token = (name = 'token') => ({ name, abi: MintableToken.abi as Abi, bytecode: MintableToken.bytecode, args: ['Test', 'TST'], recipe })
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key]) await keys.importKey(k)
  recipe = formatRecipe({ kind: 'builtin', id: 'token', sha256: await sha256Hex(hexToBytes(MintableToken.bytecode)) })
})
afterAll(() => w.stop())

test('a new chain is governed by admins: another key may add only once A adds it to admins', async () => {
  const a = await open(A.a.address)
  const { id } = await a.createChain('governed', '')
  const admins = (await a.contracts(id)).find((c) => c.name === 'admins')!.address
  const mine = await a.adminOf(id)
  expect(mine).toEqual({ ok: true, admin: admins, group: 'admins' })

  const b = await open(B.a.address)
  const v = await b.adminOf(id)
  expect(v).toEqual({ ok: false, admin: admins, group: 'admins' })
  expect(b.adminRefusal(v)).toBe('Only members of admins can add here.')
  expect(await b.canInstall(id)).toBe(false)
  // install and Set up this chain: the same check, the same copy
  await expect(b.install(id, token())).rejects.toThrow('Only members of admins can add here.')
  await expect(b.setupChain(id)).rejects.toThrow('Only members of admins can add here.')

  await a.addKey(id, B.a.address, 'b', 'this-browser', undefined, admins)
  expect(await b.adminOf(id)).toEqual({ ok: true, admin: admins, group: 'admins' })
  expect(await b.canInstall(id)).toBe(true)
  await b.install(id, token('bs'))
  expect((await a.contracts(id)).map((c) => c.name)).toContain('bs')
})

test("a chain's ChainAccess admin() equals its admins address", async () => {
  const a = await open(A.a.address)
  const { id, aliases } = await a.createChain('admin-is-admins', '')
  const at = (await a.read(id, aliases!, Aliases.abi as Abi, 'access', [])) as Address
  const admins = (await a.contracts(id)).find((c) => c.name === 'admins')!.address
  expect(((await a.read(id, at, ChainAccess.abi as Abi, 'admin', [])) as string).toLowerCase()).toBe(admins.toLowerCase())
})

test('a chain from before (its ChainAccess admin a single key): the reason names that key', async () => {
  const id = crypto.randomUUID()
  await storage.save({ id, name: 'old', desc: '', createdAt: Date.now(), status: 'local' })
  const a = await open(A.a.address)
  await a.install(id, token()) // the first install sets up ChainAccess with A as its admin
  const b = await open(B.a.address)
  const v = await b.adminOf(id)
  expect(v).toEqual({ ok: false, admin: A.a.address })
  expect(b.adminRefusal(v)).toBe(`Only ${short(A.a.address)} can add here.`)
  expect((await a.adminOf(id)).ok).toBe(true)
})

test('the recorded creator decides nothing: a record saying B made it, A its admin', async () => {
  const a = await open(A.a.address)
  const c = await a.createChain('mislabelled', '')
  await storage.save({ ...c, by: B.a.address })
  const a2 = await open(A.a.address)
  expect(await a2.canInstall(c.id)).toBe(true)
  const b = await open(B.a.address)
  expect(await b.canInstall(c.id)).toBe(false)
})

test('deploy and retry as a non-admin: refused with the same copy, before any prompt, the record kept', async () => {
  const a = await open(A.a.address)
  const { id } = await a.createChain('deploy-refused', '')
  const b = await open(B.a.address)
  keys.lock()
  prompts = 0
  await expect(b.deploy(id, { code: await w.issue() })).rejects.toThrow('Only members of admins can add here.')
  expect(prompts).toBe(0)
  const rec = (await storage.load()).find((c) => c.id === id)!
  expect(rec.status).toBe('local')
  const unfinished = { ...rec, status: 'unfinished', error: 'network', by: A.a.address } as ChainRecord
  await storage.save(unfinished)
  const b2 = await open(B.a.address)
  await expect(b2.retryDeploy(id)).rejects.toThrow('Only members of admins can add here.')
  expect(prompts).toBe(0)
  expect((await storage.load()).find((c) => c.id === id)).toEqual(unfinished)
  // nothing installs on an unfinished chain (it has no node), not even for its admin
  await expect((await open(A.a.address)).install(id, token())).rejects.toThrow('This chain wasn’t created; retry its deploy first.')
})

test("a 403 on another admin's retry (the grant isn't its) resets the record to local (the deployer needs a fresh code)", async () => {
  const a = await open(A.a.address)
  const c = await a.createChain('others-grant', '')
  const admins = (await a.contracts(c.id)).find((x) => x.name === 'admins')!.address
  await a.addKey(c.id, B.a.address, 'b', 'this-browser', undefined, admins)
  const unfinished = { ...(await storage.load()).find((x) => x.id === c.id)!, status: 'unfinished', error: 'network', by: A.a.address } as ChainRecord
  await storage.save(unfinished)
  const b = await open(B.a.address)
  await expect(b.retryDeploy(c.id)).rejects.toThrow('not allowed to create this chain')
  expect((await storage.load()).find((x) => x.id === c.id)!.status).toBe('local')
})

test("a deployed chain's admin is a few signed reads through the worker: no state download", async () => {
  const a = await open(A.a.address)
  const { id } = await a.deploy((await a.createChain('light', '')).id, { code: await w.issue() })
  const admins = (await a.contracts(id)).find((c) => c.name === 'admins')!.address
  const real = Follower.open
  let opens = 0
  Follower.open = (...args) => (opens++, real(...args))
  try {
    // the chain's own `admins` governs it on the worker, as it did locally
    expect(await a.adminOf(id)).toEqual({ ok: true, admin: admins, group: 'admins' })
    const v = await (await open(B.a.address)).adminOf(id).catch((e) => e.message)
    expect(v).toBe('no access to this chain')
  } finally { Follower.open = real }
  expect(opens).toBe(0)
})
