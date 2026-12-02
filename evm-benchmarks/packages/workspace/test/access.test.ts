import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { encodeFunctionData, keccak256, toBytes, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { ChainAccess } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, NodeClient, accessTx, mined } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace } from '../src'
import { adminKey, admin, startWorker, wasm, noWallets, sessionOf } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('ac-a'), B = acct('ac-b'), C = acct('ac-c'), W = acct('ac-w'), O = acct('ac-o')
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const aStorage = new MemoryWorkspaceStorage()
const open = async (me: Address, storage = me === A.a.address ? aStorage : new MemoryWorkspaceStorage()) =>
  Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, me), storage, wasm, followerStore: new MemoryFollowerStore(), ...noWallets })
/** A's deployed chain id; its `admins` KeyGroup (A a member) is its ChainAccess admin, as it was locally. */
let id: string, admins: Address

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key, C.key, W.key, O.key, adminKey]) await keys.importKey(k)
  const a = await open(A.a.address)
  id = (await a.deploy((await a.createChain('A chain', '')).id, { code: await w.issue() })).id
  admins = (await a.contracts(id)).find((c) => c.name === 'admins')!.address
})
afterAll(() => w.stop())

describe('chain access', () => {
  test('access lists admin, members by highest role, and me', async () => {
    const a = await open(A.a.address)
    await a.grant(id, B.a.address, 'read')
    await a.grant(id, C.a.address, 'write')
    const v = await a.access(id)
    expect(v.admin).toBe(admins)
    expect(v.me).toBe('admin')
    expect(v.members).toHaveLength(3)
    expect(v.members).toEqual(expect.arrayContaining([{ address: A.a.address, role: 'admin' }, { address: B.a.address, role: 'reader' }, { address: C.a.address, role: 'writer' }]))
    expect((await (await open(B.a.address)).access(id)).me).toBe('reader')
    expect((await (await open(C.a.address)).access(id)).me).toBe('writer')
    // a key that reads only because readOpen is on is a reader
    const c = w.as(A.a), { access } = await c.info(id)
    mined(await c.submit(id, [await accessTx(A.a, await c.nonce(id), access, 'setReadOpen', true)]))
    try { expect((await (await open(O.a.address)).access(id)).me).toBe('reader') } finally {
      mined(await c.submit(id, [await accessTx(A.a, await c.nonce(id), access, 'setReadOpen', false)]))
    }
  })

  test('grant refuses bad address, already a reader, already a writer, already the admin or an admin', async () => {
    const a = await open(A.a.address)
    for (const k of [B, C]) await a.revoke(id, k.a.address) // from the test before
    await a.grant(id, ` ${B.a.address.toLowerCase()} `, 'read')
    await expect(a.grant(id, 'nope', 'read')).rejects.toThrow('bad address')
    await expect(a.grant(id, `${B.a.address}0`, 'read')).rejects.toThrow('bad address')
    await expect(a.grant(id, B.a.address, 'read')).rejects.toThrow('already a reader')
    await a.grant(id, C.a.address.toLowerCase(), 'write')
    await expect(a.grant(id, C.a.address, 'read')).rejects.toThrow('already a writer')
    await expect(a.grant(id, C.a.address, 'write')).rejects.toThrow('already a writer')
    await expect(a.grant(id, admins.toLowerCase(), 'write')).rejects.toThrow('already the admin')
    await expect(a.grant(id, A.a.address.toLowerCase(), 'write')).rejects.toThrow('already an admin')
  })

  test('revoke removes every role; B can\'t read afterwards', async () => {
    const a = await open(A.a.address), b = await open(B.a.address)
    await a.revoke(id, B.a.address)
    await a.grant(id, B.a.address, 'read')
    await a.grant(id, B.a.address, 'write')
    expect((await a.access(id)).members).toContainEqual({ address: B.a.address, role: 'writer' })
    expect(await b.canRead(id)).toBe(true)
    await a.revoke(id, B.a.address.toLowerCase())
    expect((await a.access(id)).members.map((m) => m.address)).not.toContain(B.a.address)
    expect(await b.canRead(id)).toBe(false)
    // a non-reader's access read is the workspace's refusal, not the node's `403: …`
    await expect(b.access(id)).rejects.toThrow(/^no access to this chain$/)
  })

  test('revoke refuses the admin and me', async () => {
    const a = await open(A.a.address)
    await expect(a.revoke(id, admins.toLowerCase())).rejects.toThrow('can’t remove the admin')
    await expect(a.revoke(id, A.a.address.toLowerCase())).rejects.toThrow('can’t remove yourself')
    await a.grant(id, W.a.address, 'write')
    const wr = await open(W.a.address)
    await expect(wr.revoke(id, W.a.address.toLowerCase())).rejects.toThrow('can’t remove yourself')
    await expect(wr.revoke(id, 'x')).rejects.toThrow('bad address')
    // a non-admin's revoke of someone else is refused before signing, with the contract's words
    const grp = 'Only members of admins can change access here.'
    await expect(wr.revoke(id, C.a.address)).rejects.toThrow(grp)
    await expect(wr.grant(id, O.a.address, 'read')).rejects.toThrow(grp)
    await expect(wr.grantMany(id, [O.a.address], 'read')).rejects.toThrow(grp)
    // an admin that is a plain key (no group): its short key; an unreadable admin: the plain copy
    const real = wr.adminOf.bind(wr)
    wr.adminOf = async () => ({ ok: false, admin: A.a.address })
    await expect(wr.revoke(id, C.a.address)).rejects.toThrow(`Only ${A.a.address.slice(0, 6)}…${A.a.address.slice(-4)} can change access here.`)
    wr.adminOf = async () => { throw new Error('down') }
    await expect(wr.revoke(id, C.a.address)).rejects.toThrow('Only an admin can change access here.')
    wr.adminOf = real
    expect((await a.access(id)).members).toContainEqual({ address: W.a.address, role: 'writer' })
  })

  test('a grant that reverts on chain rejects: the admin rotated after access() was read', async () => {
    const a = await open(A.a.address)
    const other = (await a.deploy((await a.createChain('rotated', '')).id, { code: await w.issue() })).id
    const read = a.access.bind(a)
    a.access = async (id) => {
      const v = await read(id)
      const c = w.as(A.a), { access } = await c.info(id)
      const data = encodeFunctionData({ abi: ChainAccess.abi, functionName: 'setAdmin', args: [W.a.address] })
      const n = await c.nonce(id)
      // A stays a writer, so its grant is sent and mined (and reverts) rather than refused by the worker
      mined(await c.submit(id, [await accessTx(A.a, n, access, 'addWriter', A.a.address),
        await A.a.signTransaction({ type: 'eip1559', chainId: 31337, nonce: n + 1, to: access, data, gas: 300_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })]))
      return v
    }
    await expect(a.grant(other, B.a.address, 'read')).rejects.toThrow('admin only')
    expect((await (await open(W.a.address)).access(other)).members).toEqual([{ address: A.a.address, role: 'writer' }])
  })

  test('contracts on root lists its identity and onboarding', async () => {
    const r = await open(admin.address)
    const list = await r.contracts('root')
    expect(list.map((c) => c.name)).toEqual(['aliases', 'me', 'profile', 'sessions', 'onboarding'])
    expect(list[4]).toMatchObject({ address: (await new NodeClient(w.url).health()).root!.onboarding! })
    await r.dispose()
  })

  test('contracts on a fresh deployed chain: the bootstrap\'s', async () => {
    expect((await (await open(A.a.address)).contracts(id)).map((c) => c.name)).toEqual(['aliases', 'admins', 'policy', 'keys'])
  })

  test('contracts on a new local chain: the bootstrap\'s', async () => {
    const a = await open(A.a.address)
    expect((await a.contracts((await a.createChain('local', '')).id)).map((c) => c.name)).toEqual(['aliases', 'admins', 'policy', 'keys'])
  })
})
