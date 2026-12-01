import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { keccak256, toBytes, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, accessTx, mined } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace } from '../src'
import { adminKey, admin, startWorker, wasm, noWallets, sessionOf } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('sh-a'), B = acct('sh-b'), C = acct('sh-c')
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
/** shared by B, C and root's admin; A keeps its own (its deployed chain would otherwise be everyone's listed record) */
const storage = new MemoryWorkspaceStorage(), aStorage = new MemoryWorkspaceStorage()
const open = async (me: Address, s = me === A.a.address ? aStorage : storage) => Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, me), storage: s, wasm, followerStore: new MemoryFollowerStore(), ...noWallets })
/** A's deployed chain id. */
let id: string

/** A (the chain's admin) sends `fn(who)` to its ChainAccess. */
const acl = async (fn: 'addReader' | 'removeReader', who: Address) => {
  const c = w.as(A.a)
  const { access } = await c.info(id)
  mined(await c.submit(id, [await accessTx(A.a, await c.nonce(id), access, fn, who)]))
}

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key, C.key, adminKey]) await keys.importKey(k)
  const a = await open(A.a.address)
  id = (await a.deploy((await a.createChain('A chain', '')).id, { code: await w.issue() })).id
  await acl('addReader', B.a.address)
})
afterAll(() => w.stop())

describe('shared chains', () => {
  test('openShared adds a readable chain as shared, by me, named "Chain <8>"; it can be followed', async () => {
    const b = await open(B.a.address)
    const c = await b.openShared(id)
    expect(c).toMatchObject({ id, name: `Chain ${id.slice(0, 8)}`, desc: '', status: 'shared', sharedBy: [B.a.address] })
    expect(c.by).toBeUndefined()
    expect(c.dump).toBeUndefined()
    expect(b.chains()).toContainEqual(c)
    expect((await open(B.a.address)).chains()).toContainEqual(c)
    const f = await b.follower(id)
    try { expect(f.head.hash).toBe((await w.as(A.a).info(id)).head.hash) } finally { await f.dispose() }
  })

  test('openShared normalises " <ID UPPERCASE> "', async () => {
    const b = await open(B.a.address)
    expect(await b.openShared(` ${id.toUpperCase()} `)).toEqual(await b.openShared(id))
    expect(b.chains().filter((c) => c.id === id)).toHaveLength(1)
  })

  test('openShared("root") is named Root for the root admin', async () => {
    const r = await (await open(admin.address)).openShared('root')
    expect(r).toMatchObject({ id: 'root', name: 'Root', status: 'shared', sharedBy: [admin.address] })
  })

  test('openShared refuses: "nope" → bad chain id; unknown uuid → no such chain; unreadable chain → no access to this chain', async () => {
    const c = await open(C.a.address)
    await expect(c.openShared('nope')).rejects.toThrow('bad chain id')
    await expect(c.openShared(crypto.randomUUID())).rejects.toThrow('no such chain')
    await expect(c.openShared(id)).rejects.toThrow('no access to this chain')
    await expect(c.openShared('root')).rejects.toThrow('no access to this chain')
    expect(c.chains().filter((x) => x.status === 'shared')).toEqual([])
  })

  test('openShared of a chain already listed returns it unchanged', async () => {
    const a = await open(A.a.address)
    const mine = a.chains().find((c) => c.id === id)!
    expect(await a.openShared(id)).toEqual(mine)
    expect(mine.status).toBe('deployed')
    const b = await open(B.a.address)
    const first = await b.openShared(id), again = await b.openShared(id)
    expect(again).toEqual(first)
    expect((await storage.load()).filter((c) => c.id === id)).toHaveLength(1)
  })

  test('shared records are per key: hidden from a key that hasn\'t added it; each key that adds it lists it', async () => {
    const b = await open(B.a.address)
    await b.openShared(id)
    const c = await open(C.a.address)
    expect(c.chains().map((x) => x.id)).not.toContain(id)
    await expect(c.follower(id)).rejects.toThrow(`no chain ${id}`)
    await expect(c.forget(id)).rejects.toThrow(`no chain ${id}`)
    await expect(c.renameChain(id, 'x', '')).rejects.toThrow(`no chain ${id}`)
    await acl('addReader', C.a.address)
    expect(await c.openShared(id)).toMatchObject({ status: 'shared', sharedBy: [B.a.address, C.a.address] })
    expect((await storage.load()).filter((x) => x.id === id)).toHaveLength(1)
    // B (reopened, as after a key switch) still lists it
    expect((await open(B.a.address)).chains().map((x) => x.id)).toContain(id)
  })

  test('forget drops only my key: the record goes when no key is left; only shared records', async () => {
    const b = await open(B.a.address), c = await open(C.a.address)
    await b.openShared(id)
    await c.openShared(id)
    let changes = 0
    c.onChange(() => changes++)
    await c.forget(id)
    expect(changes).toBe(1)
    expect(c.chains().map((x) => x.id)).not.toContain(id)
    expect((await open(B.a.address)).chains().find((x) => x.id === id)).toMatchObject({ sharedBy: [B.a.address] })
    await (await open(B.a.address)).forget(id)
    expect((await storage.load()).map((x) => x.id)).not.toContain(id)
    const local = await b.createChain('mine', '')
    await expect(b.forget(local.id)).rejects.toThrow(`chain ${local.id} is local, not shared`)
    expect(b.chains().map((x) => x.id)).toContain(local.id)
  })

  test('a stale Workspace whose key has been dropped from sharedBy can\'t forget or rename it', async () => {
    const b = await open(B.a.address), c = await open(C.a.address)
    await b.openShared(id)
    await c.openShared(id)
    const staleB = await open(B.a.address)
    await b.forget(id) // B leaves; staleB's map still lists B
    await expect(staleB.forget(id)).rejects.toThrow(`no chain ${id}`)
    await expect(staleB.renameChain(id, 'x', '')).rejects.toThrow(`no chain ${id}`)
    expect((await storage.load()).find((x) => x.id === id)).toMatchObject({ sharedBy: [C.a.address], name: `Chain ${id.slice(0, 8)}` })
    await c.forget(id)
  })

  test('canRead turns false after the owner removes the reader', async () => {
    const b = await open(B.a.address)
    expect(await b.canRead(id)).toBe(true)
    await acl('removeReader', B.a.address)
    expect(await b.canRead(id)).toBe(false)
    await expect(b.canRead(crypto.randomUUID())).rejects.toThrow('no such chain')
  })
})
