import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, toBytes, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace } from '../src'
import { startWorker, wasm, noWallets, sessionOf } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('gm-a'), bob = acct('gm-bob').a.address, carol = acct('gm-carol').a.address, dave = acct('gm-dave').a.address
const erin = acct('gm-erin').a.address, frank = acct('gm-frank').a.address
let w: Awaited<ReturnType<typeof startWorker>>, a: Workspace, id: string
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(A.key)
  a = await Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, A.a.address), storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), ...noWallets })
  id = (await a.deploy((await a.createChain('GM chain', '')).id, { code: await w.issue() })).id
  await a.grant(id, carol, 'read')
})
afterAll(() => w.stop())

const roles = async () => Object.fromEntries((await a.access(id)).members.map((m) => [m.address.toLowerCase(), m.role]))

test('grantMany skips the admin and duplicates, upgrades a reader on write, skips existing on read', async () => {
  const upper = `0x${bob.slice(2).toUpperCase()}` as Address
  expect(await a.grantMany(id, [A.a.address, bob, upper, carol], 'write')).toEqual({ granted: [bob, carol], skipped: [A.a.address], failed: [] })
  expect(await roles()).toMatchObject({ [bob.toLowerCase()]: 'writer', [carol.toLowerCase()]: 'writer' })
  expect(await a.grantMany(id, [bob, dave], 'read')).toEqual({ granted: [dave], skipped: [bob], failed: [] })
  expect((await roles())[dave.toLowerCase()]).toBe('reader')
})

test('one failed send is recorded with its reason; the rest are still sent', async () => {
  const p = a as unknown as { accessTxs: (...x: unknown[]) => Promise<void> }, real = p.accessTxs
  let once = true
  p.accessTxs = function (this: unknown, ...x: unknown[]) {
    if (once) { once = false; return Promise.reject(new Error('node down')) }
    return real.apply(this, x)
  }
  try {
    expect(await a.grantMany(id, [bob, erin, frank], 'read')).toEqual({ granted: [frank], skipped: [bob], failed: [{ address: erin, reason: 'node down' }] })
  } finally { p.accessTxs = real }
  const r = await roles()
  expect(r[frank.toLowerCase()]).toBe('reader')
  expect(r[erin.toLowerCase()]).toBeUndefined()
})

test('a cancelled passphrase stops the whole call after one prompt', async () => {
  const p = a as unknown as { accessTxs: (...x: unknown[]) => Promise<void> }, real = p.accessTxs
  const g = acct('gm-gina').a.address, h = acct('gm-hank').a.address
  let sends = 0
  p.accessTxs = () => { sends++; return Promise.reject(new Error('cancelled')) }
  try {
    await expect(a.grantMany(id, [g, h], 'read')).rejects.toThrow('cancelled')
  } finally { p.accessTxs = real }
  expect(sends).toBe(1)
})
