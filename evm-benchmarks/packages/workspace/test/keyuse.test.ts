import { afterAll, beforeAll, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, toHex, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { ChainAccess, KeyEntries, KeyGroup } from '@evmb/contracts'
import { encodeDeployData, getContractAddress } from 'viem'
import oldAliases from './fixtures/Aliases-pre50.json'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, prepareChain } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace, formatRecipe, sha256Hex } from '../src'
import { startWorker, wasm, sessionOf } from './harness'

const A = privateKeyToAccount(keccak256(toBytes('ku-a')))
const X = privateKeyToAccount(keccak256(toBytes('ku-x'))).address
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const open = async (storage = new MemoryWorkspaceStorage()) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser')
  return Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, A.address), storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const builtin = async (name: string, k: { abi: Abi; bytecode: Hex }, id: string, args: unknown[]) =>
  ({ name, abi: k.abi, bytecode: k.bytecode, args, recipe: formatRecipe({ kind: 'builtin', id, sha256: await sha256Hex(hexToBytes(k.bytecode)) }) })

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('ku-a')))
}, 120_000)
afterAll(() => w.stop())

test('a key registered on one chain and in admins on both; an unlisted group that reported it is not shown', async () => {
  const storage = new MemoryWorkspaceStorage()
  // a chain that can't be read is left out
  await storage.save({ id: crypto.randomUUID(), name: 'gone', desc: '', createdAt: Date.now(), status: 'shared', sharedBy: [A.address] })
  const ws = await open(storage)
  const zeta = await ws.createChain('zeta', ''), alpha = await ws.createChain('alpha', '')
  const at = async (id: string, n: string) => (await ws.contracts(id)).find((c) => c.name === n)!.address
  // registered on zeta only
  await ws.write(alpha.id, await at(alpha.id, 'keys'), KeyEntries.abi, 'remove', [A.address])
  // on zeta, also in team; and in old, which reported it but is unlisted
  const team = await ws.install(zeta.id, await builtin('team', KeyGroup, 'key-group', [A.address, salt(), zeta.aliases]))
  await ws.install(zeta.id, await builtin('old', KeyGroup, 'key-group', [A.address, salt(), zeta.aliases]))
  await ws.removeKeyGroup(zeta.id, 'old')
  expect(await ws.keyUse(A.address)).toEqual([
    { chain: alpha.id, name: 'alpha', groups: [{ name: 'admins', address: await at(alpha.id, 'admins') }] },
    { chain: zeta.id, name: 'zeta', entry: { name: 'This browser', walletId: 'this-browser' },
      groups: [{ name: 'admins', address: await at(zeta.id, 'admins') }, { name: 'team', address: team.address }] },
  ])
  // a key used nowhere: each chain, no entry, no groups
  expect(await ws.keyUse(X)).toEqual([{ chain: alpha.id, name: 'alpha', groups: [] }, { chain: zeta.id, name: 'zeta', groups: [] }])
}, 60_000)

test('createKeyGroup and setupIdentity groups report to the chain’s Aliases', async () => {
  const ws = await open()
  const { id } = await ws.createChain('groups', '')
  await ws.createKeyGroup(id, 'crew', { raw: X, name: 'x', wallet: '' })
  await ws.setupIdentity(id)
  const at = async (n: string) => (await ws.contracts(id)).find((c) => c.name === n)!.address
  expect((await ws.keyUse(X))[0]!.groups).toEqual([{ name: 'crew', address: await at('crew') }])
  expect((await ws.keyUse(A.address))[0]!.groups.map((g) => g.name)).toEqual(['admins', 'me'])
  // plan 42: a group's label comes along
  await ws.setMeta(id, 'crew', { label: 'Crew team' })
  expect((await ws.keyUse(X))[0]!.groups).toEqual([{ name: 'crew', label: 'Crew team', address: await at('crew') }])
  // a whitespace-only label falls back to the alias, as labelOf does
  await ws.setMeta(id, 'crew', { label: '  ' })
  expect((await ws.keyUse(X))[0]!.groups).toEqual([{ name: 'crew', address: await at('crew') }])
}, 60_000)

test('setupChain’s admins report to the chain’s Aliases', async () => {
  const storage = new MemoryWorkspaceStorage(), { dump, aliases } = await prepareChain(A), id = crypto.randomUUID()
  await storage.save({ id, name: 'unbundled', desc: '', createdAt: Date.now(), status: 'local', by: A.address, aliases, dump })
  const ws = await open(storage)
  await ws.setupChain(id)
  expect(await ws.keyUse(A.address)).toEqual([{ chain: id, name: 'unbundled', entry: { name: 'This browser', walletId: 'this-browser' },
    groups: [{ name: 'admins', address: (await ws.contracts(id)).find((c) => c.name === 'admins')!.address }] }])
}, 60_000)

test('a group created on a chain with no Aliases yet reports to the Aliases its install sets up', async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  const dump = await node.dumpState(), id = crypto.randomUUID(), storage = new MemoryWorkspaceStorage()
  await node.dispose()
  await storage.save({ id, name: 'bare', desc: '', createdAt: Date.now(), status: 'local', dump })
  const ws = await open(storage)
  const g = await ws.createKeyGroup(id, 'crew', { raw: X, name: 'x', wallet: '' })
  expect(await ws.keyUse(X)).toEqual([{ chain: id, name: 'bare', groups: [{ name: 'crew', address: g.address }] }])
}, 60_000)

test('on a chain whose Aliases predates plan 50, a new key group still deploys (not indexed)', async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, blockEnv: { baseFeePerGas: 0n }, engine: await createRevmEngine({ wasm }) })
  const deploy = (c: { abi: unknown; bytecode: unknown }, nonce: number, args?: unknown[]) => A.signTransaction({ type: 'eip1559', maxFeePerGas: 0n, maxPriorityFeePerGas: 0n,
    chainId: 31337, nonce, gas: 3_000_000n, data: encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args } as never) })
  const nonce = Number(await node.request({ method: 'eth_getTransactionCount', params: [A.address, 'latest'] }))
  const access = getContractAddress({ from: A.address, nonce: BigInt(nonce) }), aliases = getContractAddress({ from: A.address, nonce: BigInt(nonce + 1) })
  for (const raw of [await deploy(ChainAccess, nonce), await deploy(oldAliases, nonce + 1, [access])]) await node.request({ method: 'eth_sendRawTransaction', params: [raw] })
  await node.mine()
  const dump = await node.dumpState(), id = crypto.randomUUID(), storage = new MemoryWorkspaceStorage()
  await node.dispose()
  await storage.save({ id, name: 'old', desc: '', createdAt: Date.now(), status: 'local', by: A.address, aliases, dump })
  const ws = await open(storage)
  await ws.createKeyGroup(id, 'crew', { raw: X, name: 'x', wallet: '' })
  expect((await ws.keyGroups(id)).map((g) => g.name)).toContain('crew')
  expect(await ws.keyUse(X)).toEqual([{ chain: id, name: 'old', groups: [] }])
}, 60_000)
