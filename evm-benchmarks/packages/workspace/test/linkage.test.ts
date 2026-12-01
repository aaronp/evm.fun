import { afterAll, beforeAll, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, toFunctionSelector, toHex, zeroAddress, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { Aliases, KeyEntries, KeyGroup, Policy } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider, type KeyVault } from '@evmb/keys'
import { MemoryFollowerStore, prepareChain } from '@evmb/node'
import { createWallets } from '@mychain/signer'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace, formatRecipe, sha256Hex } from '../src'
import { startWorker, wasm, sessionOf } from './harness'

const A = privateKeyToAccount(keccak256(toBytes('ke-a')))
const X = privateKeyToAccount(keccak256(toBytes('ke-x'))).address
let w: Awaited<ReturnType<typeof startWorker>>
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
const storage = new MemoryWorkspaceStorage()
const open = async (k: KeyVault = keys) => {
  const wallets = createWallets()
  wallets.register('this-browser', localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true }), 'This browser')
  return Workspace.open({ workerUrl: w.url, sessions: await sessionOf(k, A.address), storage, wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'this-browser' })
}
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const builtin = async (name: string, k: { abi: Abi; bytecode: Hex }, id: string, args: unknown[]) =>
  ({ name, abi: k.abi, bytecode: k.bytecode, args, recipe: formatRecipe({ kind: 'builtin', id, sha256: await sha256Hex(hexToBytes(k.bytecode)) }) })
/** A local chain with only ChainAccess and Aliases (A their admin), none of the bundle: deployable. */
const unbundled = async () => {
  const { dump, aliases } = await prepareChain(A)
  const id = crypto.randomUUID()
  await storage.save({ id, name: 'unbundled', desc: '', createdAt: Date.now(), status: 'local', by: A.address, aliases, dump })
  return id
}
const READ = keccak256(toHex('mychain.read')).slice(0, 10) as Hex
const WRITE = keccak256(toHex('mychain.write')).slice(0, 10) as Hex

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('ke-a')))
}, 120_000)
afterAll(() => w.stop())

test('controls and governedBy on a new chain, a selector rule, a rule moved, an unlisted key set, no policy', async () => {
  const ws = await open()
  const { id } = await ws.createChain('lk', '')
  const cs = await ws.contracts(id)
  const at = (n: string) => cs.find((c) => c.name === n)!.address
  const [adm, policy, keysAt] = [at('admins'), at('policy'), at('keys')]
  // the bootstrap's chain-wide rule
  expect(await ws.controls(id, adm)).toEqual([{ target: zeroAddress, alias: 'all contracts', action: WRITE, label: 'write' }])
  expect(await ws.governedBy(id, keysAt)).toEqual({ keySet: adm, alias: 'admins' })
  // a KeyGroup governs itself: not governed by the chain-wide rule
  expect(await ws.governedBy(id, adm)).toBeNull()
  // a selector rule is named from the built-in ABI
  const team = await ws.install(id, await builtin('team', KeyGroup, 'key-group', [A.address, salt(), ws.chains().find((c) => c.id === id)!.aliases]))
  const sel = toFunctionSelector(KeyEntries.abi.find((i) => i.type === 'function' && i.name === 'register')!)
  await ws.write(id, policy, Policy.abi, 'setRule', [keysAt, sel, team.address])
  await ws.write(id, policy, Policy.abi, 'setRule', [policy, WRITE, team.address])
  expect(await ws.controls(id, team.address)).toEqual([
    { target: keysAt, alias: 'keys', action: sel, label: 'register' },
    { target: policy, alias: 'policy', action: WRITE, label: 'write' },
  ])
  expect(await ws.governedBy(id, policy)).toEqual({ keySet: team.address, alias: 'team' })
  // moved from team to admins: no longer listed under team
  await ws.write(id, policy, Policy.abi, 'setRule', [policy, WRITE, adm])
  expect((await ws.controls(id, team.address)).map((r) => r.label)).toEqual(['register'])
  expect((await ws.controls(id, adm)).map((r) => `${r.alias}:${r.label}`)).toEqual(['all contracts:write', 'policy:write'])
  // a READ rule is labelled read
  await ws.write(id, policy, Policy.abi, 'setRule', [zeroAddress, READ, team.address])
  expect((await ws.controls(id, team.address)).map((r) => r.label)).toEqual(['read', 'register'])
  // a key set that isn't a listed group: governs, with no alias
  await ws.write(id, policy, Policy.abi, 'setRule', [keysAt, WRITE, X])
  expect(await ws.governedBy(id, keysAt)).toEqual({ keySet: X })
  expect(await ws.controls(id, X)).toEqual([{ target: keysAt, alias: 'keys', action: WRITE, label: 'write' }])
  // a policy with no rule for the contract and no chain-wide rule: nobody governs it
  await ws.write(id, policy, Policy.abi, 'setRule', [zeroAddress, WRITE, zeroAddress])
  await ws.write(id, policy, Policy.abi, 'setRule', [keysAt, WRITE, zeroAddress])
  expect(await ws.governedBy(id, keysAt)).toBeNull()
  // no policy on the chain
  expect(await ws.governedBy(await unbundled(), keysAt)).toBeNull()
  expect(await ws.controls(await unbundled(), adm)).toEqual([])
}, 120_000)

test('a selector rule on the chain\'s Aliases is named from its built-in ABI', async () => {
  const ws = await open()
  const { id } = await ws.createChain('lk-aliases', '')
  const cs = await ws.contracts(id)
  const at = (n: string) => cs.find((c) => c.name === n)!.address
  const sel = toFunctionSelector(Aliases.abi.find((i) => i.type === 'function' && i.name === 'setMeta')!)
  await ws.write(id, at('policy'), Policy.abi, 'setRule', [at('aliases'), sel, at('admins')])
  expect((await ws.controls(id, at('admins'))).map((r) => `${r.alias}:${r.label}`)).toEqual(['aliases:setMeta', 'all contracts:write'])
}, 120_000)
