// One current key: with none, reads and actions stop with SignInNeeded; choosing or switching it takes effect at the next
// send and read, in the same Workspace (never reopened).
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyGroup, MintableToken } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { createSessions, createWallets } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { MemoryWorkspaceStorage, SignInNeeded, Workspace, formatRecipe, sha256Hex } from '../src'
import { ANY, browser, startWorker, wasm } from './harness'

const A = (() => { const key = keccak256(toBytes('si-a')); return { key, a: privateKeyToAccount(key) } })()
// B: held by a second wallet (standing in for a popup wallet)
const second = memoryWallet(), B = second.held
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const wallets = createWallets()
wallets.register('this-browser', browser(keys), 'This browser')
wallets.register('second', second.wallet, 'Second')
const sessions = createSessions(wallets)
const choose = (wallet: string, key: Address) => sessions.choose(wallet, { ...ANY, purpose: 'Sign in', keys: [key] })
let ws: Workspace
let cloudId: string, localId: string, token: { name: string; abi: Abi; bytecode: `0x${string}`; args: unknown[]; recipe: string }
const signInNeeded = (p: Promise<unknown>) => p.then(() => undefined, (e) => e).then((e) => expect(e).toBeInstanceOf(SignInNeeded))

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(A.key)
  await choose('this-browser', A.a.address)
  ws = await Workspace.open({ workerUrl: w.url, sessions, storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
  cloudId = (await ws.deploy((await ws.createChain('cloud', '')).id, { code: await w.issue() })).id
  localId = (await ws.createChain('local', '')).id
  token = { name: 'token', abi: MintableToken.abi as Abi, bytecode: MintableToken.bytecode, args: ['T', 'T'], recipe: formatRecipe({ kind: 'builtin', id: 'token', sha256: await sha256Hex(hexToBytes(MintableToken.bytecode)) }) }
}, 120_000)
afterAll(() => w.stop())

test('no current key: reads (cloud, root, local) and actions stop with SignInNeeded; isIssuer is false; follow is signed-out', async () => {
  sessions.clear()
  const any = '0x0000000000000000000000000000000000000001' as Address
  for (const read of [
    () => ws.contracts(cloudId), () => ws.keyGroups(cloudId), () => ws.keyEntries(cloudId), () => ws.contracts('root'),
    () => ws.callApi(cloudId, 'api', '/'), () => ws.events(cloudId, any, KeyGroup.abi), () => ws.contracts(localId), () => ws.adminOf(localId),
  ]) {
    const e = await read().then(() => undefined, (e) => e)
    expect(e).toBeInstanceOf(SignInNeeded)
    expect(e.message).toBe('Sign in to read.')
  }
  // where a key is used: signed out is an answer to show, not 'used nowhere'
  await signInNeeded(ws.keyUse(A.a.address))
  expect(await ws.isIssuer()).toBe(false)
  await signInNeeded(ws.codes())
  await signInNeeded(ws.install(localId, token))
  await signInNeeded(ws.createChain('nope', ''))
  await signInNeeded(ws.addKey(cloudId, B, 'b', ''))
  const states: string[] = []
  const stop = ws.follow(cloudId, (s) => states.push(s))
  for (let i = 0; i < 100 && !states.length; i++) await Bun.sleep(10)
  stop()
  expect(states).toEqual(['signed-out'])
  // Sign in (choosing the key again): the same Workspace reads and sends
  await choose('this-browser', A.a.address)
  expect((await ws.contracts(cloudId)).length).toBeGreaterThan(0)
  await ws.install(localId, token)
  expect((await ws.contracts(localId)).map((c) => c.name)).toContain('token')
})

test('a key in a second wallet as the current key sends transactions: it creates and deploys a chain it governs', async () => {
  await choose('second', B)
  const { id } = await ws.createChain('bees', '')
  expect(ws.chains().find((c) => c.id === id)!.by).toBe(B)
  expect((await ws.keyGroups(id)).find((g) => g.name === 'admins')!.keys.map((k) => [k.key, k.walletId])).toEqual([[B, 'second']])
  expect(await ws.deploy(id, { code: await w.issue() })).toMatchObject({ status: 'deployed', by: B })
  await ws.install(id, token)
  expect((await ws.contracts(id)).map((c) => c.name)).toContain('token')
  expect((await ws.access(id)).me).toBe('admin')
  await choose('this-browser', A.a.address)
})

test('signed out (Lock, idle), the last key keeps its shared chains listed; their reads say Sign in', async () => {
  // B's chain, made in another browser's workspace, shared with A
  const bs = createSessions(wallets)
  await bs.choose('second', { ...ANY, purpose: 'Sign in', keys: [B] })
  const elsewhere = await Workspace.open({ workerUrl: w.url, sessions: bs, storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
  const { id } = await elsewhere.deploy((await elsewhere.createChain('theirs', '')).id, { code: await w.issue() })
  await elsewhere.grant(id, A.a.address, 'read')
  expect((await ws.openShared(id)).status).toBe('shared')
  sessions.clear()
  expect(ws.chains().map((c) => c.id)).toContain(id)
  await signInNeeded(ws.contracts(id))
  // another key's list doesn't show A's shared record
  await choose('second', B)
  expect(ws.chains().map((c) => c.id)).not.toContain(id)
  await choose('this-browser', A.a.address)
  expect(ws.chains().map((c) => c.id)).toContain(id)
})

test('switching the current key mid-session: the next read and send use the new key; no reopen; listeners told', async () => {
  await choose('this-browser', A.a.address)
  let told = 0
  const off = ws.onChange(() => told++)
  expect((await ws.adminOf(cloudId)).ok).toBe(true)
  await choose('second', B)
  expect(told).toBe(1)
  // B can't read A's cloud chain: the read went as B
  await expect(ws.adminOf(cloudId)).rejects.toThrow('no access to this chain')
  await expect(ws.install(cloudId, token)).rejects.toThrow('no access to this chain')
  // a local chain's: B isn't among its admins
  expect((await ws.adminOf(localId)).ok).toBe(false)
  await choose('this-browser', A.a.address)
  expect(told).toBe(2)
  await ws.install(cloudId, { ...token, name: 'token2' })
  expect((await ws.contracts(cloudId)).map((c) => c.name)).toContain('token2')
  off()
})
