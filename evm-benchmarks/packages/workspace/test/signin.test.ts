// Reads on a cloud chain never unlock "You" (SignInNeeded); actions unlock first, so they prompt once and succeed.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyGroup, MintableToken } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider, type KeyVault } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, SignInNeeded, Workspace, formatRecipe, sha256Hex } from '../src'
import { startWorker, wasm } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('si-a'), B = acct('si-b'), C = acct('si-c')
let w: Awaited<ReturnType<typeof startWorker>>
let asks = 0
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => (asks++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
const open = (k: KeyVault = keys) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser')
  return Workspace.open({ workerUrl: w.url, keys: k, me: A.a.address, storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}
const locked = () => { keys.lock(); asks = 0 }
let cloudId: string, localId: string, token: { name: string; abi: Abi; bytecode: `0x${string}`; args: unknown[]; recipe: string }

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(A.key)
  const ws = await open()
  cloudId = (await ws.deploy((await ws.createChain('cloud', '')).id, { code: await w.issue() })).id
  await ws.setupIdentity(cloudId)
  localId = (await ws.createChain('local', '')).id
  token = { name: 'token', abi: MintableToken.abi as Abi, bytecode: MintableToken.bytecode, args: ['T', 'T'], recipe: formatRecipe({ kind: 'builtin', id: 'token', sha256: await sha256Hex(hexToBytes(MintableToken.bytecode)) }) }
}, 120_000)
afterAll(() => w.stop())

test('locked: reads on a cloud chain stop with SignInNeeded and never ask; isIssuer is false', async () => {
  locked()
  const ws = await open()
  const any = '0x0000000000000000000000000000000000000001' as Address
  for (const read of [
    () => ws.contracts(cloudId), () => ws.keyGroups(cloudId), () => ws.keyEntries(cloudId), () => ws.contracts('root'),
    () => ws.callApi(cloudId, 'api', '/'), () => ws.events(cloudId, any, KeyGroup.abi),
  ]) {
    const e = await read().then(() => undefined, (e) => e)
    expect(e).toBeInstanceOf(SignInNeeded)
    expect(e.message).toBe('Sign in to read.')
  }
  // where a key is used: signed out is an answer to show, not 'used nowhere'
  expect(await ws.keyUse(A.a.address).catch((e) => e)).toBeInstanceOf(SignInNeeded)
  expect(await ws.isIssuer()).toBe(false)
  await expect(ws.codes()).rejects.toBeInstanceOf(SignInNeeded) // root's local copy
  expect(asks).toBe(0)
  // signed in, the same workspace reopens root's copy (the stopped open wasn't kept): A isn't root's reader, so now a refusal
  await (await keys.resolve(A.a.address, 'Sign in')).withSigner(async () => {})
  const e = await ws.codes().then(() => undefined, (e) => e)
  expect(e).not.toBeInstanceOf(SignInNeeded)
  expect(e.name).toBe('FollowerRemoved')
  expect(asks).toBe(1)
})

test('locked: a local chain reads', async () => {
  locked()
  const ws = await open()
  expect((await ws.contracts(localId)).map((c) => c.name)).toEqual(['aliases', 'admins', 'policy', 'keys'])
  expect((await ws.keyGroups(localId)).map((g) => g.name)).toEqual(['admins'])
  expect(asks).toBe(0)
})

test('locked: follow reports signed-out, without asking', async () => {
  locked()
  const ws = await open()
  const states: string[] = []
  const stop = ws.follow(cloudId, (s) => states.push(s))
  for (let i = 0; i < 100 && !states.length; i++) await Bun.sleep(10)
  stop()
  expect(states).toEqual(['signed-out'])
  expect(asks).toBe(0)
})

test('locked: addKey asks once and succeeds; then reads need no ask', async () => {
  locked()
  const ws = await open()
  await ws.addKey(cloudId, B.a.publicKey, 'Phone', '')
  expect(asks).toBe(1)
  expect((await ws.identity(cloudId) as { keys: { key: Address }[] }).keys.map((k) => k.key)).toContain(B.a.address)
  expect((await ws.contracts(cloudId)).length).toBeGreaterThan(0)
  expect(asks).toBe(1)
})

test('locked: registerKey asks once and succeeds', async () => {
  locked()
  const ws = await open()
  await ws.registerKey(cloudId, C.a.address, 'Laptop', '')
  expect(asks).toBe(1)
  expect((await ws.keyEntries(cloudId)).map((e) => e.key)).toContain(C.a.address)
})

test('locked: install asks once and succeeds', async () => {
  locked()
  const ws = await open()
  await ws.install(cloudId, token)
  expect(asks).toBe(1)
  expect((await ws.contracts(cloudId)).map((c) => c.name)).toContain('token')
  expect(asks).toBe(1)
})

test('a vault without isOpen: reads unlock as before', async () => {
  locked()
  const ws = await open(Object.assign(Object.create(keys), { isOpen: undefined }) as KeyVault)
  expect((await ws.contracts(cloudId)).length).toBeGreaterThan(0)
  expect(asks).toBe(1)
})
