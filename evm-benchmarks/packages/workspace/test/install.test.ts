import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { MintableToken } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace, formatRecipe, parseRecipe, sha256Hex, validName, type Recipe } from '../src'
import { createNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { startWorker, wasm, noWallets, sessionOf } from './harness'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('in-a'), B = acct('in-b'), W = acct('in-w')
let w: Awaited<ReturnType<typeof startWorker>>
let prompts = 0
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => (prompts++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
const open = async (me: Address, s = storage) => Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, me), storage: s, wasm, followerStore: new MemoryFollowerStore(), ...noWallets })
let recipe: string
/** A creation that leaves no code, so its register reverts with `no contract`. */
const empty = { name: 'empty', abi: [] as Abi, bytecode: '0x00' as const, args: [], recipe: '' }
const token = (name = 'token') => ({ name, abi: MintableToken.abi as Abi, bytecode: MintableToken.bytecode, args: ['Test', 'TST'], recipe })

beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key, W.key]) await keys.importKey(k)
  recipe = formatRecipe({ kind: 'builtin', id: 'token', sha256: await sha256Hex(hexToBytes(MintableToken.bytecode)) })
})
afterAll(() => w.stop())

describe('recipes', () => {
  test('format / parse round-trip all three kinds', () => {
    const all: Recipe[] = [
      { kind: 'builtin', id: 'token', sha256: 'ab'.repeat(32) },
      { kind: 'market', index: 'https://x.dev/u@v/index.json', id: 'kv', version: 'v0.1', contract: 'KeyValueStore', sha256: 'cd'.repeat(32) },
      { kind: 'draft', id: 'd1', contract: 'Mine', sha256: 'ef'.repeat(32) },
      // a marketplace entry without a version
      { kind: 'market', index: 'https://x.dev/index.json', id: 'kv', version: '', contract: 'KeyValueStore', sha256: 'cd'.repeat(32) },
    ]
    for (const r of all) expect(parseRecipe(formatRecipe(r))).toEqual(r)
    expect(formatRecipe(all[1]!)).toBe(`market:https://x.dev/u@v/index.json#kv@v0.1;contract=KeyValueStore;sha256=${'cd'.repeat(32)}`)
    expect(parseRecipe('')).toBeUndefined()
    expect(parseRecipe('other:x')).toBeUndefined()
  })

  test('sha256Hex of a string is of its UTF-8 bytes', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(await sha256Hex(new TextEncoder().encode('é'))).toBe(await sha256Hex('é'))
  })

  test('validName is Aliases.sol\'s rule', () => {
    for (const n of ['token', 'kv-2', 'a', 'x'.repeat(32)]) expect(validName(n)).toBe(true)
    for (const n of ['', 'Token', 'token 2', 'x'.repeat(33), 'access-controls', 'a_b']) expect(validName(n)).toBe(false)
  })
})

/** The names every new chain starts with. */
const BUNDLE = ['aliases', 'admins', 'policy', 'keys']

describe('install on a local chain', () => {
  test('installs MintableToken: listed with its recipe; the record has by = me and aliases', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('local', '')
    expect((await a.contracts(id)).map((c) => c.name)).toEqual(BUNDLE)
    expect(await a.canInstall(id)).toBe(true)
    const v = await a.install(id, token())
    expect(v).toMatchObject({ name: 'token', recipe, params: '["Test","TST"]' })
    expect((await a.contracts(id)).at(-1)).toEqual(v)
    const rec = (await open(A.a.address)).chains().find((c) => c.id === id)!
    expect(rec.by).toBe(A.a.address)
    expect(rec.aliases).toMatch(/^0x[0-9a-fA-F]{40}$/)
  })

  test('two installs started together both land', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('pair', '')
    await Promise.all([a.install(id, token('one')), a.install(id, token('two'))])
    expect((await a.contracts(id)).map((c) => c.name).sort()).toEqual([...BUNDLE, 'one', 'two'].sort())
  })

  test('bad name before any prompt; a taken name; another key is not admin', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('refusals', '')
    keys.lock()
    prompts = 0
    for (const n of ['Token', 'token 2']) await expect(a.install(id, token(n))).rejects.toThrow('bad name')
    expect(prompts).toBe(0)
    await a.install(id, token())
    await expect(a.install(id, token())).rejects.toThrow('name taken')
    const b = await open(B.a.address)
    expect(await b.canInstall(id)).toBe(false)
    await expect(b.install(id, token('other'))).rejects.toThrow(/^Only .+ can add here\.$/)
  })

  test('a creation that lands with a register that reverts', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('unnamed', '')
    await expect(a.install(id, empty)).rejects.toThrow('deployed but not named: no contract')
    expect((await a.contracts(id)).map((c) => c.name)).toEqual(BUNDLE)
    await a.install(id, token())
    expect((await a.contracts(id)).map((c) => c.name)).toEqual([...BUNDLE, 'token'])
  })
})

test('a bare local chain\'s first install sets up ChainAccess and Aliases, which lists itself', async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  const dump = await node.dumpState()
  await node.dispose()
  const id = crypto.randomUUID()
  await storage.save({ id, name: 'bare', desc: '', createdAt: Date.now(), status: 'local', dump })
  const a = await open(A.a.address)
  await a.install(id, token())
  const cs = await a.contracts(id)
  expect(cs.map((c) => c.name)).toEqual(['aliases', 'token'])
  expect(cs[0]!.address).toBe(a.chains().find((c) => c.id === id)!.aliases!)
})

test('a bare local chain refuses the name aliases (its first install lists Aliases as aliases)', async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  const dump = await node.dumpState()
  await node.dispose()
  const id = crypto.randomUUID()
  await storage.save({ id, name: 'bare-2', desc: '', createdAt: Date.now(), status: 'local', dump })
  const a = await open(A.a.address)
  await expect(a.install(id, token('aliases'))).rejects.toThrow('name taken')
  expect(a.chains().find((c) => c.id === id)!.aliases).toBeUndefined()
})

describe('uninstall', () => {
  const names = async (a: Workspace, id: string) => (await a.contracts(id)).map((c) => c.name)
  test('local: removes only the entry; kept and unknown names are refused', async () => {
    const a = await open(A.a.address)
    const { id } = await a.createChain('un-local', '')
    await a.install(id, token())
    keys.lock()
    prompts = 0
    await expect(a.uninstall(id, 'keys')).rejects.toThrow("keys can't be removed")
    await expect(a.uninstall(id, 'aliases')).rejects.toThrow("aliases can't be removed")
    expect(prompts).toBe(0)
    await expect(a.uninstall(id, 'nope')).rejects.toThrow('no such contract')
    await a.uninstall(id, 'token')
    expect(await names(a, id)).toEqual(BUNDLE)
  })
  test('cloud: removes the entry', async () => {
    const a = await open(A.a.address)
    const id = (await a.deploy((await a.createChain('un-cloud', '')).id, { code: await w.issue() })).id
    await a.install(id, token())
    await a.uninstall(id, 'token')
    expect(await names(a, id)).toEqual(BUNDLE)
  })
})

describe('install on a cloud chain', () => {
  let id: string
  beforeAll(async () => {
    const a = await open(A.a.address)
    id = (await a.deploy((await a.createChain('cloud', '')).id, { code: await w.issue() })).id
  })

  test('as admin: lands and lists', async () => {
    const a = await open(A.a.address)
    expect(await a.canInstall(id)).toBe(true)
    const v = await a.install(id, token())
    expect((await a.contracts(id)).at(-1)).toEqual(v)
  })

  test('a writer is not admin', async () => {
    await (await open(A.a.address)).grant(id, W.a.address, 'write')
    const wr = await open(W.a.address, new MemoryWorkspaceStorage())
    await wr.openShared(id)
    expect(await wr.canInstall(id)).toBe(false)
    await expect(wr.install(id, token('mine'))).rejects.toThrow(/^Only .+ can add here\.$/)
  })

  test('a creation that lands with a register that reverts', async () => {
    await expect((await open(A.a.address)).install(id, empty)).rejects.toThrow('deployed but not named: no contract')
  })
})
