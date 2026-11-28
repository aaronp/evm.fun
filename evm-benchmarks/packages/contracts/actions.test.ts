import {expect, test} from 'bun:test'
import {createNode} from 'webevm'
import {createPublicClient, createWalletClient, custom, encodeFunctionData, getAddress, keccak256, parseEventLogs, toHex, type Abi, type Address, type Hex} from 'viem'
import {getEip712Domain} from 'viem/actions'
import {privateKeyToAccount} from 'viem/accounts'
import {KeyGroup, Profile, Session, type Contract} from './index.ts'

const A = privateKeyToAccount(`0x${'11'.repeat(32)}`)
const B = privateKeyToAccount(`0x${'22'.repeat(32)}`)
const C = privateKeyToAccount(`0x${'33'.repeat(32)}`)
const K = getAddress('0x00000000000000000000000000000000000000a1')
type Account = typeof A
const t = 1_000_000n
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const types = {Action: [{name: 'data', type: 'bytes'}, {name: 'nonce', type: 'bytes32'}, {name: 'deadline', type: 'uint64'}]} as const

async function setup(fn: (c: Awaited<ReturnType<typeof ctx>>) => Promise<void>) {
  const node = await createNode({
    chainId: 31337,
    miningConfig: {type: 'auto'},
    blockEnv: {timestamp: t},
    initialBalances: {[A.address]: 10n ** 21n, [C.address]: 10n ** 21n},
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
  const reverts = (from: Account, to: Address, abi: Abi, functionName: string, args: unknown[], reason: string | RegExp) =>
    expect(pub.simulateContract({account: from, address: to, abi, functionName, args} as any)).rejects.toThrow(reason)
  const read = (to: Address, abi: Abi, functionName: string, args: unknown[] = []) => pub.readContract({address: to, abi, functionName, args} as any) as Promise<any>
  /** `signer`'s signed Action calling `functionName(args)` on `to`, read from `to`'s own eip712Domain. */
  const sign = async (signer: Account, to: Address, abi: Abi, functionName: string, args: unknown[], deadline = t + 3600n) => {
    const {domain} = await getEip712Domain(pub, {address: to})
    const message = {data: encodeFunctionData({abi, functionName, args} as any), nonce: salt() as Hex, deadline}
    return [message, await signer.signTypedData({domain, types, primaryType: 'Action', message})] as const
  }
  const kg = await deploy(KeyGroup, [A.address, 'secp256k1', 'laptop', '', salt()])
  return {deploy, send, reverts, read, sign, kg}
}

const addArgs = (k: Address) => [k, 'secp256k1', 'phone', '']

test('KeyGroup: a member\'s signed add, submitted by anyone, takes effect as the signer', () => setup(async ({send, read, sign, kg}) => {
  const action = await sign(A, kg, KeyGroup.abi, 'add', addArgs(B.address))
  const r = await send(C, kg, KeyGroup.abi, 'act', [...action])
  expect(await read(kg, KeyGroup.abi, 'isMember', [B.address])).toBe(true)
  const [ev] = parseEventLogs({abi: KeyGroup.abi, logs: r.logs, eventName: 'Acted'}) as any[]
  expect(ev.args).toEqual({signer: A.address, nonce: action[0].nonce})
  expect(await read(kg, KeyGroup.abi, 'isMember', [C.address])).toBe(false)
}), 60_000)

test('KeyGroup: act refuses non-members, expired, reused, bad and wrong-domain signatures', () => setup(async ({deploy, send, reverts, read, sign, kg}) => {
  const act = (action: readonly unknown[], reason: string | RegExp) => reverts(C, kg, KeyGroup.abi, 'act', [...action], reason)
  await act(await sign(B, kg, KeyGroup.abi, 'add', addArgs(C.address)), 'members only')
  await act(await sign(A, kg, KeyGroup.abi, 'add', addArgs(B.address), t - 1n), 'expired')
  const once = await sign(A, kg, KeyGroup.abi, 'add', addArgs(B.address))
  await send(C, kg, KeyGroup.abi, 'act', [...once])
  await act(once, 'nonce used')
  const [m] = await sign(A, kg, KeyGroup.abi, 'remove', [B.address])
  await act([m, `0x${'ab'.repeat(65)}`], 'bad signature')
  await act([m, '0x1234'], 'bad signature')
  // same args, another salt: the signature is for kg2's domain, so on kg it recovers to some non-member
  const kg2 = await deploy(KeyGroup, [A.address, 'secp256k1', 'laptop', '', salt()])
  const other = await sign(A, kg2, KeyGroup.abi, 'add', addArgs(C.address))
  await act(other, /members only|bad signature/)
  expect(await read(kg, KeyGroup.abi, 'isMember', [C.address])).toBe(false)
  // a nested act can't swap in another signer
  const inner = await sign(A, kg, KeyGroup.abi, 'add', addArgs(C.address))
  await act(await sign(B, kg, KeyGroup.abi, 'act', [...inner]), 'nested act')
}), 60_000)

test('KeyGroup: a signed remove of the last key reverts "last key"; direct calls still authorise msg.sender', () => setup(async ({send, reverts, read, sign, kg}) => {
  await reverts(C, kg, KeyGroup.abi, 'act', [...await sign(A, kg, KeyGroup.abi, 'remove', [A.address])], 'last key')
  await reverts(C, kg, KeyGroup.abi, 'add', addArgs(C.address), 'members only')
  await send(A, kg, KeyGroup.abi, 'add', addArgs(B.address))
  expect(await read(kg, KeyGroup.abi, 'isMember', [B.address])).toBe(true)
}), 60_000)

test('KeyGroup and Session expose their EIP-712 domain with the constructor salt', () => setup(async ({deploy, read}) => {
  const s = salt()
  const kg = await deploy(KeyGroup, [A.address, 'secp256k1', 'laptop', '', s])
  const session = await deploy(Session, [await deploy(Profile, [kg]), s])
  for (const at of [kg, session])
    expect(await read(at, KeyGroup.abi, 'eip712Domain')).toEqual(['0x1f', 'mychain', '1', 31337n, at, s, []])
}), 60_000)

test('Session: a me member\'s signed approve and revoke, submitted by anyone', () => setup(async ({deploy, send, read, sign, reverts, kg}) => {
  const session = await deploy(Session, [await deploy(Profile, [kg]), salt()])
  const approve = [K, keccak256(toHex('site')), t + 100n, true, [{target: K, read: true, write: false}]]
  await reverts(C, session, Session.abi, 'act', [...await sign(B, session, Session.abi, 'approve', approve)], 'me only')
  await send(C, session, Session.abi, 'act', [...await sign(A, session, Session.abi, 'approve', approve)])
  expect(await read(session, Session.abi, 'get', [K])).toMatchObject({key: K, approvedBy: A.address, revoked: false})
  await send(C, session, Session.abi, 'act', [...await sign(A, session, Session.abi, 'revoke', [K])])
  expect((await read(session, Session.abi, 'get', [K])).revoked).toBe(true)
}), 60_000)
