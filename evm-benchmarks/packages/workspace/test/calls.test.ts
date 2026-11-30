import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { MintableToken } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, NodeClient } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace, formatRecipe, sha256Hex } from '../src'
import { startWorker, wasm, noWallets } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('calls-a'), B = acct('calls-b')
/** The names every new chain starts with. */
const BUNDLE = ['admins', 'policy', 'keys']
let w: Awaited<ReturnType<typeof startWorker>>
let prompts = 0
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => (prompts++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
const open = (me: Address, s = storage) => Workspace.open({ workerUrl: w.url, keys, me, storage: s, wasm, followerStore: new MemoryFollowerStore(), ...noWallets })
const record = async (id: string) => (await storage.load()).find((c) => c.id === id)!
let recipe: string
const abi = MintableToken.abi as Abi
const token = (name = 'token') => ({ name, abi, bytecode: MintableToken.bytecode, args: ['Test', 'TST'], recipe })

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key]) await keys.importKey(k)
  recipe = formatRecipe({ kind: 'builtin', id: 'token', sha256: await sha256Hex(hexToBytes(MintableToken.bytecode)) })
})
afterAll(() => w.stop())

/** NodeClient.submit replaced by `fn` (given the real one) while `run` runs. */
async function withSubmit<A>(fn: (real: NodeClient['submit'], c: NodeClient, id: string, txs: `0x${string}`[]) => ReturnType<NodeClient['submit']>, run: () => Promise<A>) {
  const real = NodeClient.prototype.submit
  NodeClient.prototype.submit = function (this: NodeClient, id, txs) { return fn(real, this, id, txs) }
  try { return await run() } finally { NodeClient.prototype.submit = real }
}

describe('deploying a local chain copies its names', () => {
  test('two installs → the cloud chain lists both, same targets and recipes; aliases cleared', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('two', '')
    await a.install(id, token('one'))
    await a.install(id, token('two'))
    const local = await a.contracts(id)
    const c = await a.deploy(id, { code: await w.issue() })
    expect(c).toMatchObject({ status: 'deployed' })
    expect(c.error).toBeUndefined()
    expect(c.aliases).toBeUndefined()
    expect((await record(id)).aliases).toBeUndefined()
    const cloud = await a.contracts(id)
    expect(cloud.map(({ name, address, recipe, params }) => ({ name, address, recipe, params })))
      .toEqual(local.map(({ name, address, recipe, params }) => ({ name, address, recipe, params })))
  })

  test('an install and a deploy started together: the cloud chain lists the install', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('race', '')
    const code = await w.issue()
    await Promise.all([a.install(id, token()), a.deploy(id, { code })])
    expect((await record(id)).status).toBe('deployed')
    expect((await a.contracts(id)).map((c) => c.name)).toEqual([...BUNDLE, 'token'])
  })

  test('two Workspaces (two tabs) installing on one local chain together: both land, under the chain\'s Web Lock', async () => {
    const names: string[] = []
    let tail = Promise.resolve()
    // one lock for every name: enough for one chain
    const locks = { request: (name: string, fn: () => Promise<unknown>) => { names.push(name); const p = tail.then(fn); tail = p.then(() => {}, () => {}); return p } }
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
    try {
      const a = await open(A.a.address)
      const { id } = await a.createChain('tabs', '')
      const b = await open(A.a.address)
      await Promise.all([a.install(id, token('one')), b.install(id, token('two'))])
      expect((await a.contracts(id)).map((c) => c.name).sort()).toEqual([...BUNDLE, 'one', 'two'].sort())
      expect(names).toEqual([`evmb-chain-${id}`, `evmb-chain-${id}`])
    } finally { delete (navigator as { locks?: unknown }).locks }
  })

  test('a local chain as a key that isn\'t its admin: deploy refused by ChainAccess, before any prompt', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('as-a', '')
    await a.install(id, token())
    const code = await w.issue()
    const b = await open(B.a.address)
    keys.lock()
    prompts = 0
    await expect(b.deploy(id, { code })).rejects.toThrow('Only members of admins can add here.')
    expect(prompts).toBe(0)
    expect((await record(id)).status).toBe('local')
  })

  test('a copy that fails → deployed with names not copied; retry copies only the missing name', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('copy-fails', '')
    await a.install(id, token('one'))
    await a.install(id, token('two'))
    const local = (await record(id)).aliases
    const code = await w.issue()
    // the copy's submit lands only its first register, then fails
    await withSubmit(async (real, c, chain, txs) => {
      await real.call(c, chain, txs.slice(0, 1))
      throw new Error('boom')
    }, () => expect(a.deploy(id, { code })).rejects.toThrow('names not copied: boom'))
    expect(await record(id)).toMatchObject({ status: 'deployed', error: 'names not copied: boom', aliases: local })
    expect((await a.contracts(id)).map((c) => c.name)).toEqual(['admins'])
    const sent: number[] = []
    // locked: the copy retry unlocks (one prompt) before its signed admin check, so no SignInNeeded
    keys.lock()
    prompts = 0
    const c = await withSubmit((real, cl, chain, txs) => (sent.push(txs.length), real.call(cl, chain, txs)), () => a.retryDeploy(id))
    expect(prompts).toBe(1)
    expect(sent).toEqual([BUNDLE.length + 1])
    expect(c.status).toBe('deployed')
    expect(c.error).toBeUndefined()
    expect(c.aliases).toBeUndefined()
    expect(await record(id)).toEqual(c)
    expect((await a.contracts(id)).map((c) => c.name)).toEqual([...BUNDLE, 'one', 'two'])
    await expect(a.retryDeploy(id)).rejects.toThrow(`chain ${id} is deployed, not unfinished`)
  })
})

for (const where of ['local', 'cloud'] as const) describe(`calls on a ${where} chain`, () => {
  let id: string, at: Address
  beforeAll(async () => {
    const a = await open(A.a.address)
    id = (await a.createChain(where, '')).id
    if (where === 'cloud') await a.deploy(id, { code: await w.issue() })
    at = (await a.install(id, token())).address
  })

  test('write mint, then read balanceOf; events newest first, limit respected', async () => {
    const a = await open(A.a.address)
    await a.write(id, at, abi, 'mint', [B.a.address, 5n])
    await a.write(id, at, abi, 'mint', [B.a.address, 7n])
    expect(await a.read(id, at, abi, 'balanceOf', [B.a.address])).toBe(12n)
    const ev = await a.events(id, at, abi)
    expect(ev.map((e) => e.name)).toEqual(['Transfer', 'Transfer', 'OwnershipTransferred'])
    expect(ev[0]!.args).toMatchObject({ to: B.a.address, value: 7n })
    expect(ev[1]!.args).toMatchObject({ value: 5n })
    expect(ev[0]!.block).toBeGreaterThan(ev[1]!.block)
    expect(ev[0]!.tx).toMatch(/^0x[0-9a-f]{64}$/)
    expect(await a.events(id, at, abi, 1)).toEqual([ev[0]!])
  })

  test('a reverting write throws its reason; nothing changes', async () => {
    const a = await open(A.a.address)
    const before = await a.read(id, at, abi, 'balanceOf', [A.a.address])
    await expect(a.write(id, at, abi, 'transfer', [B.a.address, 1n])).rejects.toThrow('ERC20InsufficientBalance')
    expect(await a.read(id, at, abi, 'balanceOf', [A.a.address])).toBe(before)
  })
})

describe('drafts', () => {
  test('save, update, list newest first, delete', async () => {
    const a = await open(A.a.address, new MemoryWorkspaceStorage())
    expect(await a.drafts()).toEqual([])
    const one = await a.saveDraft({ name: 'one', source: 'contract A {}' })
    const two = await a.saveDraft({ name: 'two', source: 'contract B {}', from: 'market:x#kv@v1;contract=KV;sha256=00' })
    expect(one.id).toBeString()
    expect(two).toMatchObject({ name: 'two', from: 'market:x#kv@v1;contract=KV;sha256=00' })
    expect(await a.drafts()).toEqual([two, one])
    const edited = await a.saveDraft({ id: one.id, name: 'one', source: 'contract A2 {}' })
    expect(edited.id).toBe(one.id)
    expect(edited.updatedAt).toBeGreaterThan(two.updatedAt)
    expect(await a.drafts()).toEqual([edited, two])
    await a.deleteDraft(two.id)
    expect(await a.drafts()).toEqual([edited])
  })
})
