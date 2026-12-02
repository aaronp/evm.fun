import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, toBytes, type Abi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { Aliases, KeyGroup, Profile } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, mined, redeemTx } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, OLD_CHAIN, Workspace, siteHash, type Install } from '../src'
import v2 from '../../node/test/ChainAccess.v2.json'
import { admin, adminKey, now, startWorker, wasm, sessionOf } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('id-a'), B = acct('id-b'), K = acct('id-k'), RB = acct('id-rb'), RC = acct('id-rc')
let w: Awaited<ReturnType<typeof startWorker>>
let prompts = 0
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => (prompts++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
// signs identity actions with the first key of `me` this store holds, without asking
const wallets = () => { const ws = createWallets(); ws.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser'); return ws }
const open = async (me: Address, s = storage) => Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, me), storage: s, wasm, followerStore: new MemoryFollowerStore(), wallets: wallets(), defaultWallet: 'this-browser' })
/** The names every new chain starts with. */
const BUNDLE = ['aliases', 'admins', 'policy', 'keys']
const newChain = async (a: Workspace) => (await a.deploy((await a.createChain('id', '')).id, { code: await w.issue() })).id
/** B's raw setMetadata on `profile`, straight to the worker. */
const bWrites = async (id: string, profile: Address) => {
  const c = w.as(B.a)
  const data = encodeFunctionData({ abi: Profile.abi as Abi, functionName: 'setMetadata', args: ['{}'] })
  mined(await c.submit(id, [await B.a.signTransaction({ type: 'eip1559', chainId: 31337, nonce: await c.nonce(id), to: profile, data, gas: 500_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })]))
}

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key, RB.key, RC.key, adminKey]) await keys.importKey(k)
})
afterAll(() => w.stop())

describe('identity', () => {
  let id: string
  beforeAll(async () => { id = await newChain(await open(A.a.address)) })

  test('null on a fresh chain; set up: on, this key (named by its entry), the three aliases; one prompt; again a no-op', async () => {
    const a = await open(A.a.address)
    expect(await a.identity(id)).toBeNull()
    keys.lock()
    prompts = 0
    const v = await a.setupIdentity(id)
    expect(prompts).toBe(1)
    expect(v.on).toBe(true)
    expect(v.keys).toEqual([{ key: A.a.address, algorithm: 'secp256k1', name: 'This browser', signingUrl: 'this-browser', walletId: 'this-browser', addedAt: expect.any(Number), registered: true }])
    const cs = (await a.contracts(id)).slice(BUNDLE.length)
    expect((await a.contracts(id)).map((c) => c.name)).toEqual([...BUNDLE, 'me', 'profile', 'sessions'])
    expect(cs.map((c) => [c.address, c.recipe.split(';')[0]])).toEqual([[v.keyGroup, 'builtin:key-group'], [v.profile, 'builtin:profile'], [v.sessions, 'builtin:sessions']])
    expect(await a.identity(id)).toEqual(v)
    expect(await a.setupIdentity(id)).toEqual(v)
    expect((await a.contracts(id)).length).toBe(BUNDLE.length + 3)
  })

  test('an interrupted setup resumes without a second KeyGroup', async () => {
    const a = await open(A.a.address)
    const other = await newChain(a)
    const install = a.install.bind(a)
    let n = 0
    a.install = async (id: string, c: Install) => { if (n++ === 1) throw new Error('interrupted'); return install(id, c) }
    await expect(a.setupIdentity(other)).rejects.toThrow('interrupted')
    const me = (await a.contracts(other)).slice(BUNDLE.length).map((c) => c.address)
    expect(me).toHaveLength(1)
    const v = await a.setupIdentity(other)
    expect(v.keyGroup).toBe(me[0]!)
    expect(v.on).toBe(true)
    expect((await a.contracts(other)).map((c) => c.name)).toEqual([...BUNDLE, 'me', 'profile', 'sessions'])
  })

  test('a local chain sets up identity too', async () => {
    const a = await open(A.a.address)
    expect((await a.setupIdentity((await a.createChain('local', '')).id)).on).toBe(true)
  })

  test('addKey: listed and B can write; removeKey: B can\'t', async () => {
    const a = await open(A.a.address)
    const { profile } = (await a.identity(id))!
    await expect(a.addKey(id, 'nope', 'B', '')).rejects.toThrow('bad key')
    await a.addKey(id, B.a.publicKey, 'Phone', '')
    // A is in admins: addKey registers B's entry too
    expect((await a.identity(id))!.keys.map((k) => [k.key, k.name])).toEqual([[A.a.address, 'This browser'], [B.a.address, 'Phone']])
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

  test('a chain whose ChainAccess predates sessions: unsupported, and set up refuses before installing anything', async () => {
    const a = await open(A.a.address)
    const { dump } = await a.createChain('scratch', '')
    const old = crypto.randomUUID(), c = w.as(A.a)
    const deploy = (abi: unknown, bytecode: unknown, nonce: number, args?: unknown[]) =>
      A.a.signTransaction({ type: 'eip1559', chainId: 31337, nonce, data: encodeDeployData({ abi: abi as Abi, bytecode: bytecode as Hex, args } as never), gas: 3_000_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })
    // A's nonce after the dump's bootstrap (ChainAccess, Aliases, its self-register, three installs, the rule, the entry, setAdmin)
    const n = 12
    const setup = [await deploy(v2.abi, v2.bytecode, n), await deploy(Aliases.abi, Aliases.bytecode, n + 1, [getContractAddress({ from: A.a.address, nonce: BigInt(n) })])]
    // the old ChainAccess and an Aliases on it, mined into the dump: the chain is served through them
    const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, blockEnv: { baseFeePerGas: 0n }, engine: await createRevmEngine({ wasm }) })
    let oldDump
    try {
      await node.loadState(dump!)
      for (const t of setup) await node.request({ method: 'eth_sendRawTransaction', params: [t] })
      await node.mine()
      oldDump = await node.dumpState()
    } finally { await node.dispose() }
    const aliases = getContractAddress({ from: A.a.address, nonce: BigInt(n + 1) })
    await c.createChain({ chainId: old, dump: oldDump, aliases, redeem: await redeemTx(A.a, await c.nonce('root'), w.onb, await w.issue(), old) })
    const b = await open(A.a.address, new MemoryWorkspaceStorage())
    await b.openShared(old)
    expect(await b.identity(old)).toBe('unsupported')
    await expect(b.setupIdentity(old)).rejects.toThrow(OLD_CHAIN)
    expect(await b.contracts(old)).toEqual([])
  })
})

describe('root admin group', () => {
  const rootProfile = async () => (await (await open(RB.a.address)).identity('root') as { profile: Address }).profile
  /** `who` writes `setMetadata` on root's profile; resolves the submit's outcome. */
  const writes = async (who: typeof RC, profile: Address) => {
    const c = w.as(who.a), data = encodeFunctionData({ abi: Profile.abi as Abi, functionName: 'setMetadata', args: ['{}'] })
    mined(await c.submit('root', [await who.a.signTransaction({ type: 'eip1559', chainId: 31337, nonce: await c.nonce('root'), to: profile, data, gas: 500_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })]))
  }
  beforeAll(async () => {
    await w.adminCall(w.me, KeyGroup.abi as Abi, 'add', [RB.a.address])
    await (await keys.resolve(RB.a.address, 'Sign in')).withSigner(async () => {}) // reads on root need RB signed in
  })

  test('access(root) for a key of me: admin, listed once, the KeyGroup address is no member', async () => {
    const v = await (await open(RB.a.address)).access('root')
    expect(v.me).toBe('admin')
    expect(v.admin).toBe(w.me)
    const addrs = v.members.map((m) => m.address.toLowerCase())
    expect(addrs).not.toContain(w.me.toLowerCase())
    expect(addrs.filter((a) => a === RB.a.address.toLowerCase())).toHaveLength(1)
    expect(v.members.find((m) => m.address === RB.a.address)?.role).toBe('admin')
    expect(new Set(addrs).size).toBe(addrs.length)
  })

  test('addKey / removeKey on root send only KeyGroup.add / remove', async () => {
    const b = await open(RB.a.address), profile = await rootProfile(), c = w.as(RB.a)
    let n = await c.nonce('root')
    await b.addKey('root', RC.a.address, 'phone', '')
    expect(await c.nonce('root')).toBe(n + 1)
    await writes(RC, profile)
    n = await c.nonce('root')
    await b.removeKey('root', RC.a.address)
    expect(await c.nonce('root')).toBe(n + 1)
    await expect(writes(RC, profile)).rejects.toThrow(`${RC.a.address.toLowerCase()} can't write to ${profile.toLowerCase()} on this chain`)
  })

  test('grant to a key of me is refused: already an admin', async () => {
    await expect((await open(RB.a.address)).grant('root', RB.a.address, 'write')).rejects.toThrow('already an admin')
  })

  test('isIssuer: a key of me yes, a stranger no', async () => {
    expect(await (await open(RB.a.address)).isIssuer()).toBe(true)
    expect(await (await open(RC.a.address)).isIssuer()).toBe(false)
  })
})
