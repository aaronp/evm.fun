import {expect, test} from 'bun:test'
import {createNode} from 'webevm'
import {createPublicClient, createWalletClient, custom, encodeFunctionData, getAddress, keccak256, parseEventLogs, toHex, type Abi, type Address, type Hex, zeroAddress} from 'viem'
import {getEip712Domain} from 'viem/actions'
import {privateKeyToAccount} from 'viem/accounts'
import {KeyEntries, KeyGroup, Policy, type Contract} from './index.ts'

const A = privateKeyToAccount(`0x${'11'.repeat(32)}`)
const B = privateKeyToAccount(`0x${'22'.repeat(32)}`)
const C = privateKeyToAccount(`0x${'33'.repeat(32)}`)
type Account = typeof A
const t = 1_000_000n
const zero = '0x0000000000000000000000000000000000000000' as Address
const WRITE = keccak256(toHex('mychain.write')).slice(0, 10)
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const types = {Action: [{name: 'data', type: 'bytes'}, {name: 'nonce', type: 'bytes32'}, {name: 'deadline', type: 'uint64'}]} as const

async function setup(fn: (c: Awaited<ReturnType<typeof ctx>>) => Promise<void>) {
  const node = await createNode({
    chainId: 31337,
    miningConfig: {type: 'auto'},
    blockEnv: {timestamp: t},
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
  const sign = async (signer: Account, to: Address, functionName: string, args: unknown[]) => {
    const {domain} = await getEip712Domain(pub, {address: to})
    const message = {data: encodeFunctionData({abi: KeyEntries.abi, functionName, args} as any), nonce: salt() as Hex, deadline: t + 3600n}
    return [message, await signer.signTypedData({domain, types, primaryType: 'Action', message})] as const
  }
  // the bootstrap order: admins, policy, keys, the chain WRITE rule
  const admins = await deploy(KeyGroup, [A.address, salt(), zeroAddress])
  const policy = await deploy(Policy, [A.address, salt()])
  const keys = await deploy(KeyEntries, [policy, salt()])
  await send(A, policy, Policy.abi, 'setRule', [zero, WRITE, admins])
  const k = {
    send: (from: Account, fn: string, args: unknown[]) => send(from, keys, KeyEntries.abi, fn, args),
    reverts: (from: Account, fn: string, args: unknown[], reason: string) => reverts(from, keys, KeyEntries.abi, fn, args, reason),
    read: (fn: string, args: unknown[] = []) => read(keys, KeyEntries.abi, fn, args),
  }
  return {send, reverts, read, sign, admins, policy, keys, k}
}

test('admins register, update, remove', () => setup(async ({send, read, admins, keys, k}) => {
  expect(await read(keys, KeyEntries.abi, 'policy')).toBeDefined()
  const r = await k.send(A, 'register', [A.address, A.publicKey, 'secp256k1', 'laptop', 'w1'])
  expect((parseEventLogs({abi: KeyEntries.abi, logs: r.logs, eventName: 'KeyRegistered'}) as any[])[0].args).toEqual({key: A.address, name: 'laptop'})
  expect(await k.read('entry', [A.address])).toEqual({key: A.address, publicKey: A.publicKey, algorithm: 'secp256k1', name: 'laptop', walletId: 'w1', addedAt: t})
  await send(A, admins, KeyGroup.abi, 'add', [B.address])
  await k.send(A, 'register', [B.address, '0x', 'secp256k1', 'phone', ''])
  expect((await k.read('entries')).map((e: any) => e.key)).toEqual([A.address, B.address])
  expect(await k.read('has', [B.address])).toBe(true)
  expect(await k.read('has', [C.address])).toBe(false)
  const u = await k.send(B, 'update', [B.address, 'tablet', 'w2'])
  expect((parseEventLogs({abi: KeyEntries.abi, logs: u.logs, eventName: 'KeyUpdated'}) as any[])[0].args).toEqual({key: B.address})
  expect(await k.read('entry', [B.address])).toMatchObject({name: 'tablet', walletId: 'w2', publicKey: '0x', algorithm: 'secp256k1'})
  const d = await k.send(A, 'remove', [B.address])
  expect((parseEventLogs({abi: KeyEntries.abi, logs: d.logs, eventName: 'KeyRemoved'}) as any[])[0].args).toEqual({key: B.address})
  expect(await k.read('has', [B.address])).toBe(false)
  expect((await k.read('entries')).map((e: any) => e.key)).toEqual([A.address])
  // the group still holds B: removing an entry doesn't touch membership
  expect(await read(admins, KeyGroup.abi, 'isMember', [B.address])).toBe(true)
}), 60_000)

test('others are refused', () => setup(async ({send, reverts, sign, keys, k}) => {
  await k.reverts(C, 'register', [C.address, '0x', 'secp256k1', 'x', ''], 'not allowed')
  await k.send(A, 'register', [A.address, '0x', 'secp256k1', 'laptop', ''])
  await k.reverts(C, 'update', [A.address, 'x', ''], 'not allowed')
  await k.reverts(C, 'remove', [A.address], 'not allowed')
  // a non-member's signed act, even submitted by an admin, is judged as the signer
  await reverts(A, keys, KeyEntries.abi, 'act', [...await sign(C, keys, 'remove', [A.address])], 'not allowed')
  // an admin's signed act, submitted by anyone, goes through
  await send(C, keys, KeyEntries.abi, 'act', [...await sign(A, keys, 'update', [A.address, 'desk', ''])])
  expect((await k.read('entry', [A.address])).name).toBe('desk')
}), 60_000)

test('a member with no entry may register itself', () => setup(async ({send, admins, k}) => {
  await send(A, admins, KeyGroup.abi, 'add', [B.address])
  await k.send(B, 'register', [B.address, B.publicKey, 'secp256k1', 'phone', 'w'])
  expect(await k.read('has', [B.address])).toBe(true)
}), 60_000)

test('public key must match', () => setup(async ({k}) => {
  await k.reverts(A, 'register', [B.address, A.publicKey, 'secp256k1', 'x', ''], 'bad public key')
  await k.reverts(A, 'register', [A.address, `0x${A.publicKey.slice(4)}`, 'secp256k1', 'x', ''], 'bad public key') // 64 bytes, no prefix
  await k.send(A, 'register', [B.address, '0x', 'secp256k1', 'x', ''])
}), 60_000)

test('key exists / no such key', () => setup(async ({k}) => {
  await k.send(A, 'register', [A.address, '0x', 'secp256k1', 'x', ''])
  await k.reverts(A, 'register', [A.address, '0x', 'secp256k1', 'y', ''], 'key exists')
  await k.reverts(A, 'update', [B.address, 'y', ''], 'no such key')
  await k.reverts(A, 'remove', [B.address], 'no such key')
}), 60_000)
