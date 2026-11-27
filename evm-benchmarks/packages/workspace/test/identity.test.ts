import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { encodeFunctionData, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { Profile } from '@evmb/contracts'
import { BrowserKeyStore, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, mined } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace, siteHash, type Install } from '../src'
import { now, startWorker, wasm } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('id-a'), B = acct('id-b'), K = acct('id-k')
let w: Awaited<ReturnType<typeof startWorker>>
let prompts = 0
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyStore({ persistence, provider: passphraseProvider({ persistence, ask: async () => (prompts++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
const open = (me: Address, s = storage) => Workspace.open({ workerUrl: w.url, keys, me, storage: s, wasm, followerStore: new MemoryFollowerStore() })
const newChain = async (a: Workspace) => (await a.deploy((await a.createChain('id', '')).id, { code: await w.issue() })).id
/** B's raw setMetadata on `profile`, straight to the worker. */
const bWrites = async (id: string, profile: Address) => {
  const c = w.as(B.a)
  const data = encodeFunctionData({ abi: Profile.abi as Abi, functionName: 'setMetadata', args: ['{}'] })
  mined(await c.submit(id, [await B.a.signTransaction({ type: 'eip1559', chainId: 31337, nonce: await c.nonce(id), to: profile, data, gas: 500_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })]))
}

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key]) await keys.importKey(k)
})
afterAll(() => w.stop())

describe('identity', () => {
  let id: string
  beforeAll(async () => { id = await newChain(await open(A.a.address)) })

  test('null on a fresh chain; set up: on, this key named after the device, the three aliases; one prompt; again a no-op', async () => {
    const a = await open(A.a.address)
    expect(await a.identity(id)).toBeNull()
    keys.lock()
    prompts = 0
    const v = await a.setupIdentity(id, 'Laptop')
    expect(prompts).toBe(1)
    expect(v.on).toBe(true)
    expect(v.keys).toEqual([{ key: A.a.address, algorithm: 'secp256k1', name: 'Laptop', signingUrl: '', addedAt: expect.any(Number) }])
    const cs = await a.contracts(id)
    expect(cs.map((c) => c.name)).toEqual(['me', 'profile', 'sessions'])
    expect(cs.map((c) => [c.address, c.recipe.split(';')[0]])).toEqual([[v.keyGroup, 'builtin:key-group'], [v.profile, 'builtin:profile'], [v.sessions, 'builtin:sessions']])
    expect(await a.identity(id)).toEqual(v)
    expect(await a.setupIdentity(id, 'Other')).toEqual(v)
    expect((await a.contracts(id)).length).toBe(3)
  })

  test('an interrupted setup resumes without a second KeyGroup', async () => {
    const a = await open(A.a.address)
    const other = await newChain(a)
    const install = a.install.bind(a)
    let n = 0
    a.install = async (id: string, c: Install) => { if (n++ === 1) throw new Error('interrupted'); return install(id, c) }
    await expect(a.setupIdentity(other, 'Laptop')).rejects.toThrow('interrupted')
    const me = (await a.contracts(other)).map((c) => c.address)
    expect(me).toHaveLength(1)
    const v = await a.setupIdentity(other, 'Laptop')
    expect(v.keyGroup).toBe(me[0]!)
    expect(v.on).toBe(true)
    expect((await a.contracts(other)).map((c) => c.name)).toEqual(['me', 'profile', 'sessions'])
  })

  test('a local chain is refused', async () => {
    const a = await open(A.a.address)
    await expect(a.setupIdentity((await a.createChain('local', '')).id, 'Laptop')).rejects.toThrow('Identity needs a cloud chain.')
  })

  test('addKey: listed and B can write; removeKey: B can\'t', async () => {
    const a = await open(A.a.address)
    const { profile } = (await a.identity(id))!
    await expect(a.addKey(id, 'nope', 'B')).rejects.toThrow('bad key')
    await a.addKey(id, B.a.publicKey, 'Phone')
    expect((await a.identity(id))!.keys.map((k) => [k.key, k.name])).toEqual([[A.a.address, 'Laptop'], [B.a.address, 'Phone']])
    await bWrites(id, profile)
    await a.removeKey(id, B.a.address)
    expect((await a.identity(id))!.keys.map((k) => k.key)).toEqual([A.a.address])
    await expect(bWrites(id, profile)).rejects.toThrow(`${B.a.address.toLowerCase()} can't write to ${profile.toLowerCase()} on this chain`)
  })

  test('approve, list with names, revoke; another site\'s key is refused', async () => {
    const a = await open(A.a.address)
    const { profile } = (await a.identity(id))!
    const origin = 'http://localhost:5180', expiry = now() + 3600
    await a.approveSession(id, { key: K.a.address, origin, expiry, chainWrite: true, grants: [{ target: profile, read: true, write: false }] })
    const [s, ...rest] = await a.sessions(id)
    expect(rest).toEqual([])
    expect(s).toEqual({
      key: K.a.address, siteHash: siteHash(origin, K.a.address), expiry, chainWrite: true,
      grants: [{ target: profile, name: 'profile', read: true, write: false }],
      approvedBy: A.a.address, approvedAt: expect.any(Number), revoked: false,
    })
    await expect(a.approveSession(id, { key: K.a.address, origin: 'http://evil.test', expiry, chainWrite: true, grants: [] })).rejects.toThrow('key belongs to another site')
    await a.revokeSession(id, K.a.address)
    expect((await a.sessions(id))[0]!.revoked).toBe(true)
    expect(a.nodeUrl(id)).toBe(w.url)
  })
})
