import {expect, test} from 'bun:test'
import {createNode} from 'webevm'
import {createPublicClient, createWalletClient, custom, getAddress, keccak256, parseEventLogs, toHex, type Abi, type Address} from 'viem'
import {privateKeyToAccount} from 'viem/accounts'
import {KeyGroup, Profile, Session, type Contract} from './index.ts'

const A = privateKeyToAccount(`0x${'11'.repeat(32)}`)
const B = privateKeyToAccount(`0x${'22'.repeat(32)}`)
const C = privateKeyToAccount(`0x${'33'.repeat(32)}`)
type Account = typeof A
const T1 = getAddress('0x00000000000000000000000000000000000000a1')
const T2 = getAddress('0x00000000000000000000000000000000000000a2')
const T3 = getAddress('0x00000000000000000000000000000000000000a3')
const zero = '0x0000000000000000000000000000000000000000' as Address
const t = 1_000_000n
const h = keccak256(toHex('site-1'))
const h2 = keccak256(toHex('site-2'))
const grants = [{target: T1, read: true, write: true}, {target: T2, read: true, write: false}]

async function setup(fn: (c: Awaited<ReturnType<typeof ctx>>) => Promise<void>) {
  const node = await createNode({
    chainId: 31337,
    miningConfig: {type: 'auto'},
    blockEnv: {timestamp: t},
    initialBalances: {[A.address]: 10n ** 21n, [B.address]: 10n ** 21n},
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
  // the revert reason comes from simulating the call as `from`
  const reverts = (from: Account, to: Address, abi: Abi, functionName: string, args: unknown[], reason: string) =>
    expect(pub.simulateContract({account: from, address: to, abi, functionName, args} as any)).rejects.toThrow(reason)
  const read = (to: Address, abi: Abi, functionName: string, args: unknown[] = []) => pub.readContract({address: to, abi, functionName, args} as any) as Promise<any>
  const kg = await deploy(KeyGroup, [A.address, 'secp256k1', 'laptop', 'https://sign.example', toHex(crypto.getRandomValues(new Uint8Array(32)))])
  const profile = await deploy(Profile, [kg])
  const session = await deploy(Session, [profile, toHex(crypto.getRandomValues(new Uint8Array(32)))])
  return {deploy, send, reverts, read, kg, profile, session}
}

test('KeyGroup: members add and remove keys', () => setup(async ({send, reverts, read, kg}) => {
  const k = (from: Account, fn: string, args: unknown[]) => send(from, kg, KeyGroup.abi, fn, args)
  expect(await read(kg, KeyGroup.abi, 'isMember', [A.address])).toBe(true)
  expect(await read(kg, KeyGroup.abi, 'isMember', [B.address])).toBe(false)
  await reverts(B, kg, KeyGroup.abi, 'add', [B.address, 'secp256k1', 'phone', ''], 'members only')
  const r = await k(A, 'add', [B.address, 'secp256k1', 'phone', ''])
  const [ev] = parseEventLogs({abi: KeyGroup.abi, logs: r.logs, eventName: 'KeyAdded'}) as any[]
  expect(ev.args).toMatchObject({key: B.address, name: 'phone'})
  const keys = await read(kg, KeyGroup.abi, 'keys')
  expect(keys.map((x: any) => x.key)).toEqual([A.address, B.address])
  expect(keys[0]).toMatchObject({algorithm: 'secp256k1', name: 'laptop', signingUrl: 'https://sign.example', addedAt: t})
  await reverts(A, kg, KeyGroup.abi, 'add', [B.address, 'secp256k1', 'phone', ''], 'key exists')
  await k(A, 'remove', [B.address])
  expect(await read(kg, KeyGroup.abi, 'isMember', [B.address])).toBe(false)
  await reverts(A, kg, KeyGroup.abi, 'remove', [A.address], 'last key')
  await reverts(A, kg, KeyGroup.abi, 'remove', [C.address], 'no such key')
}), 60_000)

test('Profile: me and named groups', () => setup(async ({send, reverts, read, kg, profile}) => {
  const x = T1
  expect(await read(profile, Profile.abi, 'me')).toBe(kg)
  await reverts(B, profile, Profile.abi, 'setGroup', ['social', x], 'me only')
  await reverts(A, profile, Profile.abi, 'setGroup', ['me', x], 'me is reserved')
  const r = await send(A, profile, Profile.abi, 'setGroup', ['social', x])
  expect((parseEventLogs({abi: Profile.abi, logs: r.logs, eventName: 'GroupSet'}) as any[])[0].args).toMatchObject({name: 'social', group: x})
  expect(await read(profile, Profile.abi, 'group', ['social'])).toBe(x)
  expect(await read(profile, Profile.abi, 'groups')).toEqual([['social'], [x]])
  await send(A, profile, Profile.abi, 'setGroup', ['social', zero])
  expect(await read(profile, Profile.abi, 'group', ['social'])).toBe(zero)
  expect(await read(profile, Profile.abi, 'groups')).toEqual([[], []])
  await reverts(B, profile, Profile.abi, 'setMetadata', ['{}'], 'me only')
  await send(A, profile, Profile.abi, 'setMetadata', ['{"name":"a"}'])
  expect(await read(profile, Profile.abi, 'metadata')).toBe('{"name":"a"}')
}), 60_000)

test('Session: approve, allows, re-approve, revoke', () => setup(async ({send, reverts, read, session}) => {
  const allows = (target: Address, write: boolean, at: bigint) => read(session, Session.abi, 'allows', [C.address, target, write, at])
  const approve = (site = h, chainWrite = true, g: unknown[] = grants, expiry = t + 100n) => [C.address, site, expiry, chainWrite, g]
  await reverts(B, session, Session.abi, 'approve', approve(), 'me only')
  const r = await send(A, session, Session.abi, 'approve', approve())
  expect((parseEventLogs({abi: Session.abi, logs: r.logs, eventName: 'Approved'}) as any[])[0].args).toMatchObject({key: C.address, siteHash: h, expiry: t + 100n})
  expect(await allows(T1, true, t + 1n)).toBe(true)
  expect(await allows(T2, true, t + 1n)).toBe(false)
  expect(await allows(T2, false, t + 1n)).toBe(true)
  expect(await allows(T3, false, t + 1n)).toBe(false)
  expect(await allows(T1, true, t + 100n)).toBe(false)
  expect(await allows(T1, false, t + 99n)).toBe(true)

  await send(A, session, Session.abi, 'approve', approve(h, false))
  expect(await allows(T1, true, t + 1n)).toBe(false)
  expect(await allows(T1, false, t + 1n)).toBe(true)
  await reverts(A, session, Session.abi, 'approve', approve(h2), 'key belongs to another site')
  await reverts(A, session, Session.abi, 'approve', approve(h, true, grants, t), 'bad expiry')
  const many = Array.from({length: 33}, () => grants[0])
  await reverts(A, session, Session.abi, 'approve', approve(h, true, many), 'too many grants')

  await reverts(B, session, Session.abi, 'revoke', [C.address], 'me only')
  const rv = await send(A, session, Session.abi, 'revoke', [C.address])
  expect((parseEventLogs({abi: Session.abi, logs: rv.logs, eventName: 'Revoked'}) as any[])[0].args).toMatchObject({key: C.address})
  expect(await allows(T1, false, t + 1n)).toBe(false)
  expect(await allows(T2, false, t + 1n)).toBe(false)
  expect((await read(session, Session.abi, 'get', [C.address])).revoked).toBe(true)
  await send(A, session, Session.abi, 'approve', approve())
  const info = await read(session, Session.abi, 'get', [C.address])
  expect(info).toMatchObject({key: C.address, siteHash: h, expiry: t + 100n, chainWrite: true, approvedBy: A.address, revoked: false})
  expect(info.grants).toEqual(grants)
  expect(await allows(T1, true, t + 1n)).toBe(true)
  await reverts(A, session, Session.abi, 'revoke', [B.address], 'no such session')
  const all = await read(session, Session.abi, 'all')
  expect(all.map((x: any) => x.key)).toEqual([C.address])
}), 60_000)

test('KeyGroup: allows is isMember; members lists the key addresses', () => setup(async ({send, read, kg}) => {
  expect(await read(kg, KeyGroup.abi, 'allows', [A.address, '0x' + '00'.repeat(16), zero])).toBe(true)
  expect(await read(kg, KeyGroup.abi, 'allows', [B.address, '0x' + '00'.repeat(16), zero])).toBe(false)
  expect(await read(kg, KeyGroup.abi, 'members')).toEqual([A.address])
  await send(A, kg, KeyGroup.abi, 'add', [B.address, 'secp256k1', 'phone', ''])
  expect(await read(kg, KeyGroup.abi, 'members')).toEqual([A.address, B.address])
}), 60_000)
