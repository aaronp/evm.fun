import {expect, test} from 'bun:test'
import {createNode} from 'webevm'
import {createPublicClient, createWalletClient, custom, getAddress, keccak256, parseEventLogs, toFunctionSelector, toHex, type Abi, type Address, zeroAddress} from 'viem'
import {privateKeyToAccount} from 'viem/accounts'
import {KeyGroup, Policy, type Contract} from './index.ts'

const A = privateKeyToAccount(`0x${'11'.repeat(32)}`)
const B = privateKeyToAccount(`0x${'22'.repeat(32)}`)
const C = privateKeyToAccount(`0x${'33'.repeat(32)}`)
type Account = typeof A
const T = getAddress('0x00000000000000000000000000000000000000a1')
const T2 = getAddress('0x00000000000000000000000000000000000000a2')
const zero = '0x0000000000000000000000000000000000000000' as Address
const WRITE = keccak256(toHex('mychain.write')).slice(0, 10)
const READ = keccak256(toHex('mychain.read')).slice(0, 10)
const SEL = toFunctionSelector('add(address)')
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))

async function setup(fn: (c: Awaited<ReturnType<typeof ctx>>) => Promise<void>) {
  const node = await createNode({
    chainId: 31337,
    miningConfig: {type: 'auto'},
    initialBalances: {[A.address]: 10n ** 21n, [B.address]: 10n ** 21n, [C.address]: 10n ** 21n},
  })
  try {
    await fn(await ctx(node))
  } finally {
    await node.dispose()
  }
}

async function ctx(node: Awaited<ReturnType<typeof createNode>>) {
  const transport = custom({request: ({method, params}: any) => node.request({method, params}) as any})
  const pub = createPublicClient({transport})
  const wallet = (a: Account) => createWalletClient({account: a, transport})
  const deploy = async (c: Contract, args: unknown[] = []) => getAddress((await pub.waitForTransactionReceipt({
    hash: await wallet(A).deployContract({abi: c.abi, bytecode: c.bytecode, args, chain: null} as any),
  })).contractAddress!)
  const send = async (from: Account, to: Address, abi: Abi, functionName: string, args: unknown[]) => {
    const r = await pub.waitForTransactionReceipt({hash: await wallet(from).writeContract({address: to, abi, functionName, args, chain: null} as any)})
    expect(r.status).toBe('success')
    return r
  }
  const reverts = (from: Account, to: Address, abi: Abi, functionName: string, args: unknown[], reason: string) =>
    expect(pub.simulateContract({account: from, address: to, abi, functionName, args} as any)).rejects.toThrow(reason)
  const read = (to: Address, abi: Abi, functionName: string, args: unknown[] = []) => pub.readContract({address: to, abi, functionName, args} as any) as Promise<any>
  const group = (k: Account) => deploy(KeyGroup, [k.address, salt(), zeroAddress])
  const [gA, gB, gC] = [await group(A), await group(B), await group(C)]
  const policy = await deploy(Policy, [A.address, salt()])
  const p = {
    set: (from: Account, target: Address, action: string, g: Address) => send(from, policy, Policy.abi, 'setRule', [target, action, g]),
    clear: (from: Account, target: Address, action: string) => send(from, policy, Policy.abi, 'clearRule', [target, action]),
    allows: (a: Account, target: Address, action: string) => read(policy, Policy.abi, 'allows', [a.address, target, action]),
    reverts: (from: Account, fn: string, args: unknown[], reason: string) => reverts(from, policy, Policy.abi, fn, args, reason),
  }
  return {read, policy, p, gA, gB, gC}
}

test('READ and WRITE are the derived constants', () => setup(async ({read, policy}) => {
  expect(await read(policy, Policy.abi, 'WRITE')).toBe(WRITE)
  expect(await read(policy, Policy.abi, 'READ')).toBe(READ)
  expect(await read(policy, Policy.abi, 'policy')).toBe(policy)
}), 60_000)

test('bootstrap sets the first rule, then loses the power', () => setup(async ({policy, p, gA, gB}) => {
  await p.reverts(B, 'setRule', [zero, WRITE, gB], 'not allowed')
  const r = await p.set(A, zero, WRITE, gB) // bootstrap need not be in the group
  expect((parseEventLogs({abi: Policy.abi, logs: r.logs, eventName: 'RuleSet'}) as any[])[0].args).toEqual({target: zero, action: WRITE, allows: gB})
  await p.reverts(A, 'setRule', [zero, WRITE, gA], 'not allowed')
  await p.reverts(A, 'clearRule', [zero, WRITE], 'not allowed')
  await p.set(B, T, WRITE, gA) // a member of the governing group may
  expect(await p.allows(A, T, WRITE)).toBe(true)
  expect(await p.allows(B, policy, toFunctionSelector('setRule(address,bytes4,address)'))).toBe(true)
}), 60_000)

test('lookup order', () => setup(async ({read, policy, p, gA, gB, gC}) => {
  expect(await p.allows(A, T, SEL)).toBe(false) // no rule at all is a no
  await p.set(A, zero, WRITE, gA)
  await p.set(A, T, WRITE, gB)
  await p.set(A, T, SEL, gC)
  expect(await p.allows(C, T, SEL)).toBe(true)
  expect(await p.allows(B, T, SEL)).toBe(false)
  expect(await p.allows(B, T, WRITE)).toBe(true)
  expect(await p.allows(B, T, '0x12345678')).toBe(true)
  expect(await p.allows(A, T, '0x12345678')).toBe(false)
  expect(await p.allows(A, T2, SEL)).toBe(true)
  expect(await p.allows(B, T2, SEL)).toBe(false)
  expect(await read(policy, Policy.abi, 'ruleOf', [T, SEL])).toBe(gC)
  expect(await read(policy, Policy.abi, 'ruleOf', [T, '0x12345678'])).toBe(gB)
  expect(await read(policy, Policy.abi, 'ruleOf', [T2, SEL])).toBe(gA)
  // READ is chain-level only
  expect(await read(policy, Policy.abi, 'ruleOf', [T, READ])).toBe(zero)
  await p.set(A, zero, READ, gC)
  expect(await p.allows(C, T, READ)).toBe(true)
}), 60_000)

test('a reverting key set is a no', () => setup(async ({policy, p, gA}) => {
  await p.set(A, zero, WRITE, gA)
  await p.set(A, T, WRITE, policy) // Policy has no allows(address,bytes16,address): the call reverts
  await p.set(A, T2, WRITE, B.address) // no code at all
  expect(await p.allows(A, T, WRITE)).toBe(false)
  expect(await p.allows(A, T2, WRITE)).toBe(false)
}), 60_000)

test('no lock-out', () => setup(async ({policy, p, gA, gB}) => {
  await p.set(A, zero, WRITE, gA)
  await p.reverts(A, 'setRule', [zero, WRITE, gB], 'would lock you out')
  await p.reverts(A, 'clearRule', [zero, WRITE], 'would lock you out')
  await p.reverts(A, 'setRule', [policy, WRITE, gB], 'would lock you out')
  // handing the policy to another group the caller is in is fine
  await p.set(A, policy, WRITE, gA)
  await p.set(A, zero, WRITE, gB)
  expect(await p.allows(A, T, WRITE)).toBe(false)
}), 60_000)

test('rules() lists set rules; clearRule removes', () => setup(async ({read, policy, p, gA, gB, gC}) => {
  await p.set(A, zero, WRITE, gA)
  await p.set(A, T, WRITE, gB)
  await p.set(A, T, SEL, gC)
  await p.set(A, T, WRITE, gC) // replaces in place
  const rules = () => read(policy, Policy.abi, 'rules')
  expect(await rules()).toEqual([{target: zero, action: WRITE, allows: gA}, {target: T, action: WRITE, allows: gC}, {target: T, action: SEL, allows: gC}])
  await p.clear(A, T, WRITE)
  expect(await rules()).toEqual([{target: zero, action: WRITE, allows: gA}, {target: T, action: SEL, allows: gC}])
  expect(await read(policy, Policy.abi, 'ruleOf', [T, '0x12345678'])).toBe(gA)
}), 60_000)

test('rulesFor lists a key set\'s rules through set, replace, move and clear', () => setup(async ({read, policy, p, gA, gB, gC}) => {
  const rulesFor = (g: Address) => read(policy, Policy.abi, 'rulesFor', [g])
  const r = (target: Address, action: string, allows: Address) => ({target, action, allows})
  await p.set(A, zero, WRITE, gA) // chain-wide rule appears under its key set
  await p.set(A, T, WRITE, gB)
  await p.set(A, T2, WRITE, gB)
  await p.set(A, T, SEL, gB)
  expect(await rulesFor(gA)).toEqual([r(zero, WRITE, gA)])
  expect(await rulesFor(gB)).toEqual([r(T, WRITE, gB), r(T2, WRITE, gB), r(T, SEL, gB)])
  await p.set(A, T2, WRITE, gB) // replace with the same key set: no duplicate
  expect((await rulesFor(gB)).length).toBe(3)
  await p.set(A, T, WRITE, gC) // move B -> C
  expect(await rulesFor(gB)).toEqual([r(T, SEL, gB), r(T2, WRITE, gB)])
  expect(await rulesFor(gC)).toEqual([r(T, WRITE, gC)])
  await p.clear(A, T2, WRITE)
  await p.set(A, T, SEL, zero as Address) // setRule(..., 0) removes
  expect(await rulesFor(gB)).toEqual([])
  await p.clear(A, T, WRITE)
  expect(await rulesFor(gC)).toEqual([])
  expect(await rulesFor(gA)).toEqual([r(zero, WRITE, gA)])
  expect(await read(policy, Policy.abi, 'rules')).toEqual([r(zero, WRITE, gA)])
}), 60_000)
