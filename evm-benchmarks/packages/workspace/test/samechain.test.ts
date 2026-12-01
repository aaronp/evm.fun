// Identity, access and signing behave the same on a local chain as on a deployed one (plan 46).
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyGroup } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, NodeClient } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace, type IdentityView } from '../src'
import { admin, adminKey, now, startWorker, wasm, sessionOf } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('sc-a'), R = acct('sc-r'), K = acct('sc-k'), B = acct('sc-b')
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const other = memoryWallet()
const open = async (me: Address) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser')
  wallets.register('other', other.wallet, 'Other')
  return Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, me), storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}
let ws: Workspace, id: string, v: IdentityView

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, adminKey]) await keys.importKey(k)
  ws = await open(A.a.address)
  id = (await ws.createChain('local', '')).id
}, 120_000)
afterAll(() => w.stop())

test('a local chain: setupIdentity installs me, profile and sessions and turns sessions on; identity reads it', async () => {
  v = await ws.setupIdentity(id)
  expect(v.on).toBe(true)
  expect(v.keys.map((k) => k.key)).toEqual([A.a.address])
  expect((await ws.contracts(id)).map((c) => c.name)).toEqual(['aliases', 'admins', 'policy', 'keys', 'me', 'profile', 'sessions'])
  expect(await ws.identity(id)).toEqual(v)
})

test('a local chain: grant a reader, access lists it (from ChainAccess); revoke removes it', async () => {
  await ws.grant(id, R.a.address, 'read')
  const a = await ws.access(id)
  expect(a.me).toBe('admin')
  expect(a.admin).toBe((await ws.contracts(id)).find((c) => c.name === 'admins')!.address)
  expect(a.members).toEqual([{ address: A.a.address, role: 'admin' }, { address: R.a.address, role: 'reader' }])
  await expect(ws.grant(id, R.a.address, 'read')).rejects.toThrow('already a reader')
  await ws.revoke(id, R.a.address)
  expect((await ws.access(id)).members).toEqual([{ address: A.a.address, role: 'admin' }])
})

test('a local chain: sessions approve and list', async () => {
  await ws.approveSession(id, { key: K.a.address, origin: 'http://site.test', expiry: now() + 3600, chainWrite: false, grants: [{ target: v.profile, read: true, write: false }] })
  expect((await ws.sessions(id)).map((s) => [s.key, s.approvedBy])).toEqual([[K.a.address, A.a.address]])
})

test('a local chain: an addKey signed with another wallet\'s key is that key\'s act, not me', async () => {
  await ws.addKey(id, other.held, 'Other', 'other')
  await ws.addKey(id, B.a.address, 'b', '', 'other')
  expect((await ws.identity(id) as IdentityView).keys.map((k) => k.key)).toEqual([A.a.address, other.held, B.a.address])
  const acted = (await ws.events(id, v.keyGroup, KeyGroup.abi as Abi)).filter((e) => e.name === 'Acted').map((e) => e.args.signer)
  expect(acted).toEqual([other.held, A.a.address]) // newest first
})

test('root: identity works as before', async () => {
  const r = await (await open(admin.address)).identity('root')
  expect(r).toMatchObject({ keyGroup: w.me, on: true })
})

test('deploy keeps the chain: the same admins, reader, identity and sessions in force on the worker; no names copied, nothing to retry', async () => {
  await ws.grant(id, R.a.address, 'read')
  const view = async () => ({ admin: await ws.adminOf(id), access: await ws.access(id), identity: await ws.identity(id), sessions: await ws.sessions(id), contracts: await ws.contracts(id) })
  const before = await view()
  const real = NodeClient.prototype.submit
  const submits: string[] = []
  NodeClient.prototype.submit = function (this: NodeClient, chain, txs) { submits.push(chain); return real.call(this, chain, txs) }
  let c
  try { c = await ws.deploy(id, { code: await w.issue() }) } finally { NodeClient.prototype.submit = real }
  expect(c.status).toBe('deployed')
  expect(c.error).toBeUndefined()
  expect(submits).not.toContain(id)
  expect(await view()).toEqual(before)
  // the reader's grant is the deployed chain's own ChainAccess: R reads it through the worker
  expect((await w.as(R.a).info(id)).head.number).toBeGreaterThan(0)
  await expect(ws.retryDeploy(id)).rejects.toThrow(`chain ${id} is deployed, not unfinished`)
}, 60_000)
