import {expect, test} from 'bun:test'
import {createNode} from 'webevm'
import {createPublicClient, createWalletClient, custom, getAddress, keccak256, parseEventLogs, toHex, type Address, zeroAddress} from 'viem'
import {privateKeyToAccount} from 'viem/accounts'
import {Aliases, ChainAccess, KeyGroup, Profile, Session} from './index.ts'

const admin = privateKeyToAccount(`0x${'11'.repeat(32)}`)
const joiner = privateKeyToAccount(`0x${'22'.repeat(32)}`)
type Account = typeof admin

async function setup(fn: (c: Awaited<ReturnType<typeof ctx>>) => Promise<void>) {
  const blockEnv = {timestamp: 1_000_000n}
  const node = await createNode({
    chainId: 31337,
    miningConfig: {type: 'auto'},
    blockEnv,
    initialBalances: {[admin.address]: 10n ** 21n, [joiner.address]: 10n ** 21n},
  })
  try {
    await fn(await ctx(node, blockEnv))
  } finally {
    await node.dispose()
  }
}

async function ctx(node: Awaited<ReturnType<typeof createNode>>, blockEnv: {timestamp: bigint}) {
  const transport = custom({request: ({method, params}: any) => node.request({method, params}) as any})
  const pub = createPublicClient({transport})
  const wallet = (a: Account) => createWalletClient({account: a, transport})
  const access = (await pub.waitForTransactionReceipt({
    hash: await wallet(admin).deployContract({abi: ChainAccess.abi, bytecode: ChainAccess.bytecode, chain: null}),
  })).contractAddress!
  const aliases = (await pub.waitForTransactionReceipt({
    hash: await wallet(admin).deployContract({abi: Aliases.abi, bytecode: Aliases.bytecode, args: [access], chain: null}),
  })).contractAddress!
  // fixed gas so a revert is mined (status 'reverted') instead of failing estimation
  const send = async (from: Account, to: Address, abi: any, functionName: string, args: unknown[]) =>
    pub.waitForTransactionReceipt({hash: await wallet(from).writeContract({address: to, abi, functionName, args, chain: null, gas: 500_000n} as any)})
  const acc = (from: Account, fn: string, args: unknown[]) => send(from, access, ChainAccess.abi, fn, args)
  const read = (fn: string, args: unknown[] = []) => pub.readContract({address: access, abi: ChainAccess.abi, functionName: fn, args} as any)
  const deploy = async (c: {abi: any; bytecode: `0x${string}`}, args: unknown[]) => getAddress((await pub.waitForTransactionReceipt({
    hash: await wallet(admin).deployContract({abi: c.abi, bytecode: c.bytecode, args, chain: null}),
  })).contractAddress!)
  return {pub, access: getAddress(access), aliases, send, acc, read, blockEnv, deploy}
}

const code = 'one-two-three-four'
const hash = keccak256(toHex(code))

test('admin is the deployer', () => setup(async ({read}) => {
  expect(await read('admin')).toBe(admin.address)
}), 60_000)

test('a create-chain code: claim succeeds once, adds no role, emits Claimed', () => setup(async ({acc, read}) => {
  expect((await acc(admin, 'invite', [hash, 3600n, 1, 4])).status).toBe('success')
  const r = await acc(joiner, 'claim', [code])
  expect(r.status).toBe('success')
  const [ev] = parseEventLogs({abi: ChainAccess.abi, logs: r.logs, eventName: 'Claimed'}) as any[]
  expect(ev.args).toMatchObject({codeHash: hash, who: joiner.address, usesLeft: 0})
  expect(await read('canWrite', [joiner.address])).toBe(false)
  expect(await read('canRead', [joiner.address])).toBe(false)
  expect(await read('readers')).toEqual([])
  expect((await acc(joiner, 'claim', [code])).status).toBe('reverted')
}), 60_000)

test('a 2-use code refuses the third claim', () => setup(async ({acc}) => {
  await acc(admin, 'invite', [hash, 3600n, 2, 4])
  expect((await acc(joiner, 'claim', [code])).status).toBe('success')
  expect((await acc(admin, 'claim', [code])).status).toBe('success')
  expect((await acc(joiner, 'claim', [code])).status).toBe('reverted')
}), 60_000)

test('an expired code is refused', () => setup(async ({acc, blockEnv}) => {
  await acc(admin, 'invite', [hash, 60n, 1, 4])
  blockEnv.timestamp += 61n
  expect((await acc(joiner, 'claim', [code])).status).toBe('reverted')
}), 60_000)

test('invite with grants 0 or 16 reverts; 7 and 15 are fine', () => setup(async ({acc}) => {
  expect((await acc(admin, 'invite', [hash, 60n, 1, 0])).status).toBe('reverted')
  expect((await acc(admin, 'invite', [hash, 60n, 1, 16])).status).toBe('reverted')
  expect((await acc(admin, 'invite', [hash, 60n, 1, 7])).status).toBe('success')
  expect((await acc(admin, 'invite', [hash, 60n, 1, 15])).status).toBe('success')
}), 60_000)

test('Aliases: only the ChainAccess admin can register', () => setup(async ({send, aliases, access}) => {
  const args = ['demo', access, 'recipe', '{}', '0x0000000000000000000000000000000000000000']
  expect((await send(joiner, aliases, Aliases.abi, 'register', args)).status).toBe('reverted')
  expect((await send(admin, aliases, Aliases.abi, 'register', args)).status).toBe('success')
}), 60_000)

// grants -> [in readers, in writers, canWrite]; the create bit (4) never adds a role
const cases: [number, boolean, boolean][] = [[1, true, false], [2, false, true], [6, false, true], [7, true, true]]
for (const [g, isR, isW] of cases) {
  test(`grants ${g}: claim adds ${isR ? 'reader ' : ''}${isW ? 'writer' : ''}`.trim(), () => setup(async ({acc, read}) => {
    await acc(admin, 'invite', [hash, 3600n, 1, g])
    expect((await acc(joiner, 'claim', [code])).status).toBe('success')
    expect(await read('readers')).toEqual(isR ? [joiner.address] : [])
    expect(await read('writers')).toEqual(isW ? [joiner.address] : [])
    expect(await read('canRead', [joiner.address])).toBe(isR || isW)
    expect(await read('canWrite', [joiner.address])).toBe(isW)
  }), 60_000)
}

test('expiry boundary: claim at expiry succeeds, at expiry+1 is refused', () => setup(async ({acc, blockEnv}) => {
  await acc(admin, 'invite', [hash, 60n, 2, 4])
  blockEnv.timestamp += 60n
  expect((await acc(joiner, 'claim', [code])).status).toBe('success')
  blockEnv.timestamp += 1n
  expect((await acc(joiner, 'claim', [code])).status).toBe('reverted')
}), 60_000)

test('deploy invite adds writer and deployer', () => setup(async ({acc, read}) => {
  await acc(admin, 'invite', [hash, 3600n, 1, 8])
  expect((await acc(joiner, 'claim', [code])).status).toBe('success')
  expect(await read('writers')).toEqual([joiner.address])
  expect(await read('deployers')).toEqual([joiner.address])
  expect(await read('canDeploy', [joiner.address])).toBe(true)
  expect(await read('readers')).toEqual([])
}), 60_000)

test('a writer or reader invite never grants deploy', () => setup(async ({acc, read}) => {
  await acc(admin, 'invite', [hash, 3600n, 1, 7])
  await acc(joiner, 'claim', [code])
  expect(await read('canDeploy', [joiner.address])).toBe(false)
}), 60_000)

test('removeDeployer keeps writer', () => setup(async ({acc, read}) => {
  await acc(admin, 'addWriter', [joiner.address])
  await acc(admin, 'addDeployer', [joiner.address])
  expect(await read('canDeploy', [joiner.address])).toBe(true)
  expect((await acc(joiner, 'removeDeployer', [joiner.address])).status).toBe('reverted')
  await acc(admin, 'removeDeployer', [joiner.address])
  expect(await read('canDeploy', [joiner.address])).toBe(false)
  expect(await read('canWrite', [joiner.address])).toBe(true)
}), 60_000)

test('admin canDeploy without being listed', () => setup(async ({read}) => {
  expect(await read('canDeploy', [admin.address])).toBe(true)
  expect(await read('deployers')).toEqual([])
}), 60_000)

test('removeWriter also drops deploy; a plain writer invite does not bring it back', () => setup(async ({acc, read}) => {
  await acc(admin, 'invite', [hash, 3600n, 1, 8])
  await acc(joiner, 'claim', [code])
  await acc(admin, 'removeWriter', [joiner.address])
  expect(await read('canDeploy', [joiner.address])).toBe(false)
  expect(await read('deployers')).toEqual([])
  await acc(admin, 'invite', [hash, 3600n, 1, 2])
  await acc(joiner, 'claim', [code])
  expect(await read('canWrite', [joiner.address])).toBe(true)
  expect(await read('canDeploy', [joiner.address])).toBe(false)
}), 60_000)

test('addDeployer also makes the key a writer', () => setup(async ({acc, read}) => {
  await acc(admin, 'addDeployer', [joiner.address])
  expect(await read('canWrite', [joiner.address])).toBe(true)
}), 60_000)

test('canCall: chain roles, then a session key on its granted targets only', () => setup(async ({pub, access, send, acc, read, deploy, blockEnv}) => {
  const C = privateKeyToAccount(`0x${'33'.repeat(32)}`).address
  const [T1, T3] = [getAddress(`0x${'a1'.repeat(20)}`), getAddress(`0x${'a3'.repeat(20)}`)]
  const t = blockEnv.timestamp
  const canCall = (a: Address, target: Address, write: boolean, at = t + 1n) => read('canCall', [a, target, write, at])
  const kg = await deploy(KeyGroup, [admin.address, toHex(crypto.getRandomValues(new Uint8Array(32))), zeroAddress])
  const session = await deploy(Session, [await deploy(Profile, [kg]), toHex(crypto.getRandomValues(new Uint8Array(32)))])
  await send(admin, session, Session.abi, 'approve', [C, keccak256(toHex('site')), t + 100n, true, [{target: T1, read: true, write: true}]])

  expect(await read('sessions')).toBe('0x0000000000000000000000000000000000000000')
  await acc(admin, 'addWriter', [joiner.address])
  expect(await canCall(joiner.address, T3, true)).toBe(true)
  expect(await canCall(C, T1, false)).toBe(false)
  await acc(admin, 'setReadOpen', [true])
  expect(await canCall(C, T3, false)).toBe(true)
  await acc(admin, 'setReadOpen', [false])

  await expect(pub.simulateContract({account: joiner, address: access, abi: ChainAccess.abi, functionName: 'setSessions', args: [session]} as any)).rejects.toThrow('admin only')
  const r = await acc(admin, 'setSessions', [session])
  expect((parseEventLogs({abi: ChainAccess.abi, logs: r.logs, eventName: 'Sessions'}) as any[])[0].args).toEqual({sessions: session})
  expect(await read('sessions')).toBe(session)
  expect(await canCall(C, T1, true)).toBe(true)
  expect(await canCall(C, T3, true)).toBe(false)
  expect(await canCall(C, T1, true, t + 100n)).toBe(false)
  await acc(admin, 'setSessions', ['0x0000000000000000000000000000000000000000'])
  expect(await canCall(C, T1, true)).toBe(false)
}), 60_000)

const keyC = privateKeyToAccount(`0x${'33'.repeat(32)}`)

test('plain-key admin: isAdmin and admins', () => setup(async ({read}) => {
  expect(await read('isAdmin', [admin.address])).toBe(true)
  expect(await read('isAdmin', [joiner.address])).toBe(false)
  expect(await read('admins')).toEqual([admin.address])
}), 60_000)

test('a KeyGroup admin: members are admin, removed members are not', () => setup(async ({send, acc, read, deploy, pub, access}) => {
  const kg = await deploy(KeyGroup, [admin.address, toHex(crypto.getRandomValues(new Uint8Array(32))), zeroAddress])
  const kgs = (from: Account, fn: string, args: unknown[]) => send(from, kg, KeyGroup.abi, fn, args)
  expect((await acc(admin, 'setAdmin', [kg])).status).toBe('success')
  expect(await read('admin')).toBe(kg)
  expect(await read('isAdmin', [admin.address])).toBe(true)
  expect(await read('admins')).toEqual([admin.address])
  expect((await acc(admin, 'addWriter', [keyC.address])).status).toBe('success')
  expect(await read('isWriter', [keyC.address])).toBe(true)
  expect((await acc(joiner, 'addWriter', [joiner.address])).status).toBe('reverted')
  await expect(pub.simulateContract({account: joiner, address: access, abi: ChainAccess.abi, functionName: 'addWriter', args: [joiner.address]} as any)).rejects.toThrow('admin only')
  await kgs(admin, 'add', [joiner.address])
  for (const fn of ['canWrite', 'canDeploy', 'canRead', 'isAdmin']) expect(await read(fn, [joiner.address])).toBe(true)
  expect((await acc(joiner, 'setReadOpen', [true])).status).toBe('success')
  expect(await read('admins')).toEqual([admin.address, joiner.address])
  await kgs(joiner, 'remove', [admin.address])
  await acc(joiner, 'setReadOpen', [false])
  for (const fn of ['canWrite', 'canRead', 'isAdmin']) expect(await read(fn, [admin.address])).toBe(false)
  await expect(pub.simulateContract({account: admin, address: access, abi: ChainAccess.abi, functionName: 'addWriter', args: [admin.address]} as any)).rejects.toThrow('admin only')
}), 60_000)

test('a non-KeyGroup admin: isAdmin false, admins is [admin], no revert', () => setup(async ({acc, read, aliases}) => {
  await acc(admin, 'setAdmin', [aliases])
  expect(await read('isAdmin', [joiner.address])).toBe(false)
  expect(await read('canWrite', [joiner.address])).toBe(false)
  expect(await read('admins')).toEqual([getAddress(aliases)])
}), 60_000)

test('Aliases on a KeyGroup-admin ChainAccess: a member registers and removes, a non-member gets admin only', () => setup(async ({send, acc, deploy, pub, aliases, access}) => {
  const kg = await deploy(KeyGroup, [admin.address, toHex(crypto.getRandomValues(new Uint8Array(32))), zeroAddress])
  await acc(admin, 'setAdmin', [kg])
  const args = ['demo', access, 'recipe', '{}', '0x0000000000000000000000000000000000000000']
  expect((await send(admin, aliases, Aliases.abi, 'register', args)).status).toBe('success')
  expect((await send(joiner, aliases, Aliases.abi, 'register', args)).status).toBe('reverted')
  await expect(pub.simulateContract({account: joiner, address: aliases, abi: Aliases.abi, functionName: 'register', args} as any)).rejects.toThrow('admin only')
  expect((await send(admin, aliases, Aliases.abi, 'remove', ['demo'])).status).toBe('success')
}), 60_000)

test('Aliases paired with an older ChainAccess (no isAdmin): its plain admin registers, others get admin only', () => setup(async ({send, deploy, pub}) => {
  const v3 = (await import('../node/test/ChainAccess.v3.json')).default as {abi: any; bytecode: `0x${string}`}
  const old = await deploy(v3, [])
  const al = await deploy(Aliases, [old])
  const args = ['demo', old, 'recipe', '{}', '0x0000000000000000000000000000000000000000']
  expect((await send(admin, al, Aliases.abi, 'register', args)).status).toBe('success')
  await expect(pub.simulateContract({account: joiner, address: al, abi: Aliases.abi, functionName: 'register', args} as any)).rejects.toThrow('admin only')
}), 60_000)

test('Aliases indexes which groups hold a key', () => setup(async ({send, deploy, aliases, pub}) => {
  const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
  const groupsOf = (k: Address) => pub.readContract({address: aliases, abi: Aliases.abi, functionName: 'groupsOf', args: [k]} as any)
  const kg = (g: Address, fn: string, args: unknown[], from: Account = admin) => send(from, g, KeyGroup.abi, fn, args)
  const g1 = await deploy(KeyGroup, [admin.address, salt(), aliases])
  const g2 = await deploy(KeyGroup, [admin.address, salt(), aliases])
  expect(await groupsOf(admin.address)).toEqual([g1, g2]) // the constructor key is listed; in two groups lists both
  await kg(g1, 'add', [joiner.address])
  expect(await groupsOf(joiner.address)).toEqual([g1])
  await kg(g1, 'remove', [admin.address])
  expect(await groupsOf(admin.address)).toEqual([g2]) // removed from g1, still in g2
  // index zero: no reports
  const plain = await deploy(KeyGroup, [admin.address, salt(), zeroAddress])
  await kg(plain, 'add', [keyC.address])
  expect(await groupsOf(keyC.address)).toEqual([])
  expect(await groupsOf(joiner.address)).toEqual([g1])
  // a non-group caller is recorded; readers filter. left without a record and a repeated joined are no-ops
  const a = (fn: string, k: Address) => send(joiner, aliases, Aliases.abi, fn, [k])
  expect((await a('left', keyC.address)).status).toBe('success')
  await a('joined', keyC.address); await a('joined', keyC.address)
  expect(await groupsOf(keyC.address)).toEqual([joiner.address])
  await a('left', keyC.address)
  expect(await groupsOf(keyC.address)).toEqual([])
}), 60_000)

test('Aliases meta: admin sets it, others get admin only, unknown name reverts; remove keeps metas aligned with all', () => setup(async ({send, pub, aliases, access}) => {
  const z = '0x0000000000000000000000000000000000000000'
  const view = (fn: string, args: unknown[] = []) => pub.readContract({address: aliases, abi: Aliases.abi, functionName: fn, args} as any) as Promise<any>
  for (const n of ['a', 'b', 'c']) await send(admin, aliases, Aliases.abi, 'register', [n, access, 'r', '{}', z])
  for (const n of ['a', 'b', 'c']) expect((await send(admin, aliases, Aliases.abi, 'setMeta', [n, `{"label":"${n.toUpperCase()}"}`])).status).toBe('success')
  await expect(pub.simulateContract({account: joiner, address: aliases, abi: Aliases.abi, functionName: 'setMeta', args: ['a', '{}']} as any)).rejects.toThrow('admin only')
  await expect(pub.simulateContract({account: admin, address: aliases, abi: Aliases.abi, functionName: 'setMeta', args: ['nope', '{}']} as any)).rejects.toThrow('no such alias')
  expect(await view('meta', ['b'])).toBe('{"label":"B"}')
  expect(await view('metas')).toEqual(['{"label":"A"}', '{"label":"B"}', '{"label":"C"}'])
  await send(admin, aliases, Aliases.abi, 'remove', ['a']) // swap-and-pop: c moves into a's slot
  expect((await view('all')).map((x: any) => x.name)).toEqual(['c', 'b'])
  expect(await view('metas')).toEqual(['{"label":"C"}', '{"label":"B"}'])
  expect(await view('meta', ['a'])).toBe('')
  await send(admin, aliases, Aliases.abi, 'register', ['a', access, 'r', '{}', z]) // re-added: no stale meta
  expect(await view('metas')).toEqual(['{"label":"C"}', '{"label":"B"}', ''])
}), 60_000)
