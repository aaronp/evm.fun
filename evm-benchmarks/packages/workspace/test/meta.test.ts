import { afterAll, beforeAll, expect, test } from 'bun:test'
import { encodeDeployData, getContractAddress, hexToBytes, keccak256, toBytes, toHex, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { Aliases, ChainAccess, KeyGroup } from '@evmb/contracts'
import oldAliases from './fixtures/Aliases-pre50.json'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace, formatRecipe, sha256Hex } from '../src'
import { startWorker, wasm, sessionOf } from './harness'

const A = privateKeyToAccount(keccak256(toBytes('meta-a')))
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const open = async (storage = new MemoryWorkspaceStorage()) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser')
  return Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, A.address), storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const group = async (name: string) => ({ name, abi: KeyGroup.abi as Abi, bytecode: KeyGroup.bytecode as Hex, args: [A.address, salt(), '0x0000000000000000000000000000000000000000'],
  recipe: formatRecipe({ kind: 'builtin', id: 'key-group', sha256: await sha256Hex(hexToBytes(KeyGroup.bytecode as Hex)) }) })

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('meta-a')))
}, 120_000)
afterAll(() => w.stop())

/** A local chain with `x`, `y`, `z` installed after the bootstrap's contracts. */
const chain = async () => {
  const storage = new MemoryWorkspaceStorage(), ws = await open(storage)
  const c = await ws.createChain('meta', '')
  for (const n of ['x', 'y', 'z']) await ws.install(c.id, await group(n))
  const dump = async () => (await storage.load()).find((r) => r.id === c.id)!.dump
  return { ws, id: c.id, aliases: c.aliases!, dump }
}

test('setMeta writes label, icon and position, keeping unknown keys; invalid JSON reads as {}', async () => {
  const { ws, id, aliases } = await chain()
  expect(await ws.metaSupported(id)).toBe(true)
  expect((await ws.contracts(id)).every((c) => JSON.stringify(c.meta) === '{}')).toBe(true)
  await ws.write(id, aliases, Aliases.abi as Abi, 'setMeta', ['x', 'not json'])
  await ws.write(id, aliases, Aliases.abi as Abi, 'setMeta', ['y', '{"label":"Why","extra":[1]}'])
  const byName = async () => Object.fromEntries((await ws.contracts(id)).map((c) => [c.name, c.meta]))
  expect((await byName()).x).toEqual({})
  await ws.setMeta(id, 'y', { icon: 'star', position: 2 })
  expect(JSON.parse(await ws.read(id, aliases, Aliases.abi as Abi, 'meta', ['y']) as string)).toEqual({ label: 'Why', extra: [1], icon: 'star', position: 2 })
  expect((await byName()).y).toMatchObject({ label: 'Why', icon: 'star', position: 2 })
  await expect(ws.setMeta(id, 'nope', { label: 'n' })).rejects.toThrow('no such alias')
}, 60_000)

test('removing an alias in the middle keeps metas aligned with all', async () => {
  const { ws, id } = await chain()
  for (const n of ['x', 'y', 'z']) await ws.setMeta(id, n, { label: n.toUpperCase() })
  await ws.uninstall(id, 'x')
  const cs = await ws.contracts(id)
  expect(cs.map((c) => c.name)).not.toContain('x')
  for (const c of cs) expect(c.meta).toEqual(['y', 'z'].includes(c.name) ? { label: c.name.toUpperCase() } : {})
}, 60_000)

test('move swaps with the neighbour; at an end it writes nothing; down then up restores the order', async () => {
  const { ws, id, dump } = await chain()
  const order = async () => (await ws.contracts(id)).sort((a, b) => (a.meta.position ?? Infinity) - (b.meta.position ?? Infinity) || 0).map((c) => c.name)
  const start = await order(), first = start[0]!, last = start.at(-1)!
  const before = await dump()
  await ws.move(id, first, -1)
  await ws.move(id, last, 1)
  expect(await dump()).toEqual(before)
  await ws.move(id, 'y', 1)
  const i = start.indexOf('y'), swapped = [...start]
  ;[swapped[i], swapped[i + 1]] = [swapped[i + 1]!, swapped[i]!]
  expect(await order()).toEqual(swapped)
  await ws.move(id, 'y', -1)
  expect(await order()).toEqual(start)
  // with positions set, a further move keeps them distinct
  await ws.move(id, 'x', -1)
  const ps = (await ws.contracts(id)).map((c) => c.meta.position)
  expect(new Set(ps).size).toBe(ps.length)
}, 60_000)

test('keyGroups carry their meta (the chain page names groups by label)', async () => {
  const { ws, id } = await chain()
  await ws.setMeta(id, 'x', { label: 'Team X' })
  const gs = await ws.keyGroups(id)
  expect(gs.find((g) => g.name === 'x')!.meta).toEqual({ label: 'Team X' })
  expect(gs.find((g) => g.name === 'y')!.meta).toEqual({})
}, 60_000)

test('move among: the neighbour is the next listed name, others skipped; up inserts before it, down swaps; at the end of among it writes nothing', async () => {
  const { ws, id, dump } = await chain()
  const order = async () => (await ws.contracts(id)).sort((a, b) => (a.meta.position ?? Infinity) - (b.meta.position ?? Infinity) || 0).map((c) => c.name)
  const start = await order(), [a, b] = [start.indexOf('x'), start.indexOf('z')]
  expect(b - a).toBeGreaterThan(1)
  const before = await dump()
  await ws.move(id, 'x', -1, ['x', 'z'])
  expect(await dump()).toEqual(before)
  // read x and y as a collection's rows and z as a single: z up goes just before x (the anchor), keeping x before y
  expect(start.slice(a, b + 1)).toEqual(['x', 'y', 'z'])
  await ws.move(id, 'z', -1, ['x', 'z'])
  expect(await order()).toEqual([...start.slice(0, a), 'z', 'x', 'y', ...start.slice(b + 1)])
  // down swaps with the neighbour: x (the anchor) back before z, still before y
  await ws.move(id, 'z', 1, ['z', 'x'])
  expect(await order()).toEqual([...start.slice(0, a), 'x', 'z', 'y', ...start.slice(b + 1)])
  const ps = (await ws.contracts(id)).map((c) => c.meta.position)
  expect(new Set(ps).size).toBe(ps.length)
}, 60_000)

test('an Aliases without metas(): contracts list with meta {}, metaSupported false', async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, blockEnv: { baseFeePerGas: 0n }, engine: await createRevmEngine({ wasm }) })
  const deploy = (c: { abi: unknown; bytecode: unknown }, nonce: number, args?: unknown[]) => A.signTransaction({ type: 'eip1559', maxFeePerGas: 0n, maxPriorityFeePerGas: 0n,
    chainId: 31337, nonce, gas: 3_000_000n, data: encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args } as never) })
  const access = getContractAddress({ from: A.address, nonce: 0n }), aliases = getContractAddress({ from: A.address, nonce: 1n })
  for (const raw of [await deploy(ChainAccess, 0), await deploy(oldAliases, 1, [access])]) await node.request({ method: 'eth_sendRawTransaction', params: [raw] })
  await node.mine()
  const dump = await node.dumpState(), id = crypto.randomUUID(), storage = new MemoryWorkspaceStorage()
  await node.dispose()
  await storage.save({ id, name: 'old', desc: '', createdAt: Date.now(), status: 'local', by: A.address, aliases, dump })
  const ws = await open(storage)
  await ws.install(id, await group('crew'))
  await ws.install(id, await group('team'))
  expect((await ws.contracts(id)).map((c) => [c.name, c.meta])).toEqual([['crew', {}], ['team', {}]])
  expect(await ws.metaSupported(id)).toBe(false)
}, 60_000)

test('setMeta keeps color, style and nav; wrong-typed ones read as absent', async () => {
  const { ws, id, aliases } = await chain()
  await ws.setMeta(id, 'x', { color: 'teal', style: 'solid', nav: true })
  expect((await ws.contracts(id)).find((c) => c.name === 'x')!.meta).toEqual({ color: 'teal', style: 'solid', nav: true })
  await ws.write(id, aliases, Aliases.abi as Abi, 'setMeta', ['y', '{"color":3,"style":[],"nav":"yes","extra":1}'])
  expect((await ws.contracts(id)).find((c) => c.name === 'y')!.meta).toEqual({ extra: 1 })
}, 60_000)

test('reorder: same order writes nothing; one name to the front shifts the rest; unlisted names follow in their order', async () => {
  const { ws, id, dump } = await chain()
  const order = async () => (await ws.contracts(id)).sort((a, b) => (a.meta.position ?? Infinity) - (b.meta.position ?? Infinity) || 0).map((c) => c.name)
  const start = await order()
  await ws.reorder(id, start)
  const written = await dump()
  await ws.reorder(id, start)
  expect(await dump()).toEqual(written)
  await ws.reorder(id, ['z'])
  expect(await order()).toEqual(['z', ...start.filter((n) => n !== 'z')])
  const ps = (await ws.contracts(id)).map((c) => c.meta.position)
  expect(ps.sort((a, b) => a! - b!)).toEqual(start.map((_, i) => i))
  const settled = await dump()
  await ws.reorder(id, ['z'])
  expect(await dump()).toEqual(settled)
  await ws.reorder(id, ['y', 'x'])
  expect((await order()).slice(0, 2)).toEqual(['y', 'x'])
  await expect(ws.reorder(id, ['nope'])).rejects.toThrow('no such alias')
}, 60_000)
