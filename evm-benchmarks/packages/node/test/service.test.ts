import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, toBytes, toRlp, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createNode, type SerializedState } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { Aliases, ChainAccess } from '@evmb/contracts'
import v1 from './ChainAccess.v1.json'
import { ChainService, ServiceError } from '../src/service'
import { claimTx, codeHash, inviteTx, mined, prepareChain } from '../src/client'
import { freshDump } from '../scripts/bootstrap'
import { bunSql } from './bunSql'
import { wasm } from './workload'

const admin = privateKeyToAccount(keccak256(toBytes('svc-admin')))
const joiner = privateKeyToAccount(keccak256(toBytes('svc-joiner')))
const other = privateKeyToAccount(keccak256(toBytes('svc-other')))
const T0 = 1_700_000_000
const me = admin.address.toLowerCase()
const tx = { type: 'eip1559', chainId: 31337, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n } as const

let dump: SerializedState
beforeAll(async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, genesisTimestamp: BigInt(T0), engine: await createRevmEngine({ wasm }) })
  dump = await node.dumpState()
  await node.dispose()
  prepared = await prepareChain(admin, dump)
})
let prepared: Awaited<ReturnType<typeof prepareChain>>

// every service made here, disposed at the end: leaked wasm engines pile up across the whole bun test run
const made: (ChainService | null)[] = []
afterAll(() => Promise.all(made.map((s) => s?.dispose())))
const keep = <T extends ChainService | null>(s: T) => (made.push(s), s)
const open = (sql: ReturnType<typeof bunSql>, chainId = 'root') => ChainService.open(sql, wasm, { chainId }).then(keep)
const create = (sql = bunSql(), chain: { dump: SerializedState; aliases: Address } = prepared, chainId = 'root') =>
  (async () => keep(await ChainService.create(sql, wasm, { chainId, ...chain })))()

const refused = async (p: Promise<unknown>) => {
  const e = await p.catch((x) => x)
  expect(e).toBeInstanceOf(ServiceError)
  return e as ServiceError
}

test('create: served as the dump is, with its own Aliases and the ChainAccess it names', async () => {
  const s = await create()
  const info = await s.info()
  expect(info.head.number).toBe(prepared.dump.blocks.at(-1)!.number)
  expect(info.admin.toLowerCase()).toBe(me)
  expect(info.chainId).toBe('root')
  expect([info.access, info.aliases]).toEqual([prepared.access, prepared.aliases])
  expect(await s.canWrite(me)).toBe(true)
  expect(await s.canWrite(joiner.address)).toBe(false)
  expect(await s.nonceOf(me)).toBe(2)
})

test('create: a dump whose ChainAccess admin is another key is served as is (no signer check)', async () => {
  const theirs = await prepareChain(joiner, dump)
  const info = await (await create(bunSql(), theirs)).info()
  expect(info.admin.toLowerCase()).toBe(joiner.address.toLowerCase())
  expect(info.access).toBe(theirs.access)
})

describe('create refuses, and the sql holds no chain afterwards', () => {
  const NOT_ALIASES = 'aliases is not an Aliases contract in this chain'
  // an Aliases whose access() is an EOA
  const pointsAtEoa = async () => ({
    dump: await freshDump([await admin.signTransaction({ ...tx, nonce: 0, data: encodeDeployData({ abi: Aliases.abi, bytecode: Aliases.bytecode, args: [joiner.address] }), gas: 1_500_000n })]),
    aliases: getContractAddress({ from: admin.address, nonce: 0n }),
  })
  const cases: [string, () => Promise<{ dump: SerializedState; aliases: Address }>, string][] = [
    ['aliases is an EOA', async () => ({ dump: prepared.dump, aliases: joiner.address }), NOT_ALIASES],
    ['aliases is not an address', async () => ({ dump: prepared.dump, aliases: 'nope' as Address }), NOT_ALIASES],
    ['aliases has no access() (a ChainAccess)', async () => ({ dump: prepared.dump, aliases: prepared.access }), NOT_ALIASES],
    ['aliases.access() has no code', pointsAtEoa, NOT_ALIASES],
    ['a bad dump', async () => ({ dump: { bogus: true } as never, aliases: prepared.aliases }), 'bad dump: '],
  ]
  for (const [name, chain, error] of cases)
    test(name, async () => {
      const sql = bunSql()
      const e = await refused(create(sql, await chain()))
      expect([e.status, e.message.startsWith(error)]).toEqual([400, true])
      expect(await open(sql)).toBeNull()
      // a retry on the same sql works
      expect((await (await create(sql)).info()).head.number).toBe(1)
    })
})

describe('root chain: codes', () => {
  let s: ChainService
  let sql: ReturnType<typeof bunSql>
  beforeAll(async () => {
    sql = bunSql()
    s = await create(sql)
  })

  test('submit by a non-writer → 403', async () => {
    const access = (await s.info()).access
    const e = await refused(s.submit(joiner.address, [await inviteTx(joiner, 0, access, 'x', 60, 1)], T0 + 101))
    expect(e.status).toBe(403)
  })

  test('submit by a writer of a tx signed by a key with no chain role is mined', async () => {
    const fresh = await create() // own chain: mining here must not shift the shared one's block numbers
    const { access, head } = await fresh.info()
    expect((await fresh.submit(me, [await inviteTx(joiner, 0, access, 'x', 60, 1)], T0 + 101)).head.number).toBe(head.number + 1)
  })

  test('invite via submit, redeem once; again → 403; after expiry → 403; refused redeems keep no block', async () => {
    const { access } = await s.info()
    const blk = await s.submit(me, [await inviteTx(admin, 2, access, 'one-two-three-four', 3600, 1), await inviteTx(admin, 3, access, 'short-lived-code-x', 10, 2)], T0 + 200)
    expect(blk.head.number).toBe(2)
    expect(blk.results.map((r) => r.result)).toEqual(['mined', 'mined'])
    expect(await s.redeem(joiner.address, await claimTx(joiner, 0, 'one-two-three-four', access), T0 + 201)).toEqual({ codeHash: codeHash('one-two-three-four') })
    s.recordRedeem(codeHash('one-two-three-four'), joiner.address, 'chain-1', T0 + 202)
    // claim's require is block.timestamp <= expiry: the expiry second itself still redeems
    expect(await s.redeem(joiner.address, await claimTx(joiner, 1, 'short-lived-code-x', access), T0 + 210)).toEqual({ codeHash: codeHash('short-lived-code-x') })
    const head = (await s.info()).head.number
    const again = await refused(s.redeem(joiner.address, await claimTx(joiner, 2, 'one-two-three-four', access), T0 + 210))
    expect([again.status, again.message]).toEqual([403, 'bad, used or expired code'])
    expect((await refused(s.redeem(joiner.address, await claimTx(joiner, 2, 'short-lived-code-x', access), T0 + 211))).status).toBe(403)
    expect((await refused(s.redeem(joiner.address, await claimTx(joiner, 2, 'never-issued-code', access), T0 + 212))).status).toBe(403)
    // claim sent by someone else than the request signer
    expect((await refused(s.redeem(me, await claimTx(joiner, 2, 'short-lived-code-x', access), T0 + 205))).status).toBe(403)
    expect((await s.info()).head.number).toBe(head)
  })

  test('codes lists the invite with usesLeft and the recorded redeem', async () => {
    const codes = await s.codes()
    expect(codes).toEqual([
      { hash: codeHash('one-two-three-four'), expiry: T0 + 200 + 3600, usesLeft: 0, redeemed: [{ by: joiner.address, chainId: 'chain-1', at: T0 + 202 }] },
      { hash: codeHash('short-lived-code-x'), expiry: T0 + 210, usesLeft: 1, redeemed: [] },
    ])
  })

  test('open() reboots to the same info and head', async () => {
    const again = await open(sql)
    expect(await again!.info()).toEqual(await s.info())
    expect(await again!.codes()).toEqual(await s.codes())
  })

  test('two concurrent redeems of a single-use code: one succeeds, one 403, one block', async () => {
    const { access } = await s.info()
    await s.submit(me, [await inviteTx(admin, 4, access, 'race-race-race-race', 3600, 1)], T0 + 300)
    const head = (await s.info()).head.number
    const claims = [await claimTx(joiner, 2, 'race-race-race-race', access), await claimTx(other, 0, 'race-race-race-race', access)]
    const res = await Promise.allSettled([s.redeem(joiner.address, claims[0]!, T0 + 301), s.redeem(other.address, claims[1]!, T0 + 301)])
    expect(res.filter((r) => r.status === 'fulfilled').length).toBe(1)
    const lost = res.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect([lost.reason.status, lost.reason.message]).toEqual([403, 'bad, used or expired code'])
    expect((await s.info()).head.number).toBe(head + 1)
  })

  test('a writer revoked by a concurrent submit is refused', async () => {
    const { access } = await s.info()
    const acl = (nonce: number, fn: 'addWriter' | 'removeWriter') =>
      admin.signTransaction({ ...tx, nonce, to: access, data: encodeFunctionData({ abi: ChainAccess.abi, functionName: fn, args: [other.address] }), gas: 300_000n })
    await s.submit(me, [await acl(5, 'addWriter')], T0 + 400)
    expect(await s.canWrite(other.address)).toBe(true)
    const [revoke, send] = [await acl(6, 'removeWriter'), await other.signTransaction({ ...tx, nonce: await s.nonceOf(other.address), to: joiner.address, gas: 21_000n })]
    const head = (await s.info()).head.number
    const [r1, r2] = await Promise.allSettled([s.submit(me, [revoke], T0 + 401), s.submit(other.address, [send], T0 + 401)])
    expect(r1.status).toBe('fulfilled')
    expect((r2 as PromiseRejectedResult).reason.status).toBe(403)
    expect((await s.info()).head.number).toBe(head + 1)
  })

  test('a reader/writer invite on root is not a deploy code → 403, no block', async () => {
    const { access } = await s.info()
    const data = encodeFunctionData({ abi: ChainAccess.abi, functionName: 'invite', args: [codeHash('reader-writer-only-code'), 3600n, 1, 3] })
    await s.submit(me, [await admin.signTransaction({ ...tx, nonce: await s.nonceOf(me), to: access, data, gas: 300_000n })], T0 + 500)
    const head = (await s.info()).head.number
    const e = await refused(s.redeem(joiner.address, await claimTx(joiner, await s.nonceOf(joiner.address), 'reader-writer-only-code', access), T0 + 501))
    expect([e.status, e.message]).toEqual([403, 'not a deploy code'])
    expect((await s.info()).head.number).toBe(head)
    expect(await s.canRead(joiner.address)).toBe(false)
  })

  test('a redeem that would revert in its block (too little gas) → 403, no block, the code still works', async () => {
    const { access } = await s.info()
    await s.submit(me, [await inviteTx(admin, await s.nonceOf(me), access, 'low-gas-code', 3600, 1)], T0 + 600)
    const head = (await s.info()).head.number
    const nonce = await s.nonceOf(other.address)
    const low = await other.signTransaction({ ...tx, nonce, to: access, gas: 23_000n, data: encodeFunctionData({ abi: ChainAccess.abi, functionName: 'claim', args: ['low-gas-code'] }) })
    const e = await refused(s.redeem(other.address, low, T0 + 601))
    expect([e.status, e.message]).toEqual([403, 'bad, used or expired code'])
    expect((await s.info()).head.number).toBe(head)
    expect(await s.redeem(other.address, await claimTx(other, nonce, 'low-gas-code', access), T0 + 602)).toEqual({ codeHash: codeHash('low-gas-code') })
  })

  test('create on a sql that holds a chain → 409, the chain untouched', async () => {
    const before = await s.info()
    expect((await refused(create(sql))).status).toBe(409)
    expect(await s.info()).toEqual(before)
    const again = await open(sql)
    expect(await again!.info()).toEqual(before)
  })
})

describe('submit answers per tx', () => {
  let s: ChainService, access: Hex
  beforeAll(async () => {
    s = await create()
    access = (await s.info()).access
  })
  /** A tx to ChainAccess; by default a view call that succeeds (ChainAccess has no fallback, so `0x` would revert). */
  const send = (nonce: number, data: Hex = encodeFunctionData({ abi: ChainAccess.abi, functionName: 'readOpen' }), gas = 100_000n) => other.signTransaction({ ...tx, nonce, to: access, data, gas })

  test('submit [ok, gap, ok-after-gap] → mined, refused nonce, refused nonce', async () => {
    const n = await s.nonceOf(other.address)
    const head = (await s.info()).head.number
    const txs = [await send(n), await send(n + 2), await send(n + 3)]
    const r = await s.submit(me, txs, T0 + 700)
    expect(r.head.number).toBe(head + 1)
    expect(r.results.map((x) => x.hash)).toEqual(txs.map((t) => keccak256(t)))
    expect(r.results[0]).toEqual({ hash: keccak256(txs[0]!), result: 'mined', block: head + 1 })
    for (const x of r.results.slice(1)) expect(x).toMatchObject({ result: 'refused', code: 'nonce', reason: expect.stringMatching(/^nonce too high/) })
  })

  test('resending a mined batch answers mined with the same block and adds no block', async () => {
    const n = await s.nonceOf(other.address)
    const txs = [await send(n), await send(n + 1)]
    const first = await s.submit(me, txs, T0 + 710)
    expect(first.results.map((x) => x.result)).toEqual(['mined', 'mined'])
    const again = await s.submit(me, txs, T0 + 711)
    expect(again).toEqual(first)
    // a resend mixed with a fresh tx: the old ones answer their old block, the new one a new block
    const more = await s.submit(me, [...txs, await send(n + 2)], T0 + 712)
    expect(more.head.number).toBe(first.head.number + 1)
    expect(more.results.map((x) => x.result === 'mined' && x.block)).toEqual([first.head.number, first.head.number, first.head.number + 1])
  })

  test('the same tx twice in one batch is mined once', async () => {
    const t = await send(await s.nonceOf(other.address))
    const r = await s.submit(me, [t, t], T0 + 720)
    expect(r.results).toEqual([0, 1].map(() => ({ hash: keccak256(t), result: 'mined', block: r.head.number })))
  })

  test('a tx the node refuses at send is refused invalid; no accepted txs → no block', async () => {
    const head = await s.info()
    const r = await s.submit(me, [await send(await s.nonceOf(other.address), '0x', 100n)], T0 + 730)
    expect(r.head).toEqual(head.head)
    expect(r.results[0]).toMatchObject({ result: 'refused', code: 'invalid', reason: expect.stringMatching(/^intrinsic gas too low/) })
    expect((await refused(s.submit(me, ['nope' as Hex], T0 + 731))).status).toBe(400)
    // an undecodable tx whose decode error mentions "nonce" is still invalid, and its reason does not echo the tx
    const junk = `0x02${toRlp([`0x${'01'.repeat(4000)}`]).slice(2)}` as Hex // viem: "Missing Attributes: …nonce…", echoing the 8 KB tx
    const [x] = (await s.submit(me, [junk], T0 + 732)).results
    expect(x).toMatchObject({ result: 'refused', code: 'invalid' })
    expect((x as { reason: string }).reason.length).toBeLessThan(500)
  })

  test('a reverting tx is mined with status 0, reported reverted with its reason; mined() throws it', async () => {
    // claim() of a code never issued reverts
    const r = await s.submit(me, [await send(await s.nonceOf(other.address), encodeFunctionData({ abi: ChainAccess.abi, functionName: 'claim', args: ['never-issued'] }))], T0 + 740)
    expect(r.results[0]).toEqual({ hash: r.results[0]!.hash, result: 'mined', block: r.head.number, reverted: 'bad, used up or expired code' })
    const [blk] = s.blocks(r.head.number - 1).blocks
    expect((blk!.receipts[0] as { status: number }).status).toBe(0)
    expect(() => mined(r)).toThrow('bad, used up or expired code')
    // a succeeding tx carries no `reverted`; a revert with no reason → `tx reverted`
    const ok = await s.submit(me, [await send(await s.nonceOf(other.address))], T0 + 741)
    expect(ok.results[0]).not.toHaveProperty('reverted')
    expect(mined(ok)).toBe(ok)
    const bare = await s.submit(me, [await send(await s.nonceOf(other.address), '0xdeadbeef')], T0 + 742)
    expect(bare.results[0]).toMatchObject({ result: 'mined', reverted: 'tx reverted' })
  })
})

test('two concurrent creates on one sql: one chain, one 409', async () => {
  const sql = bunSql()
  const res = await Promise.allSettled([create(sql), create(sql)])
  const ok = res.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<ChainService>[]
  expect(ok.length).toBe(1)
  expect((res.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.status).toBe(409)
  const info = await ok[0]!.value.info()
  expect(info.head.number).toBe(1)
  const again = await open(sql)
  expect(await again!.info()).toEqual(info)
})

test('open() with another chain id than the one stored throws', async () => {
  const sql = bunSql()
  await create(sql)
  await expect(open(sql, 'other')).rejects.toThrow('holds chain root')
})

test('submit: a server fault (commit fails) answers 503, a tx-caused refusal stays per tx', async () => {
  const s = await create()
  const { access } = await s.info()
  const store = (s as unknown as { store: { commit: (...a: unknown[]) => void } }).store
  const commit = store.commit.bind(store)
  store.commit = () => { throw new Error('disk full') }
  const e = await refused(s.submit(me, [await inviteTx(admin, 2, access, 'fault-fault-fault-1', 60, 1)], T0 + 500))
  expect(e.status).toBe(503)
  expect(e.message).toContain('disk full')
  store.commit = commit
  // the node was rebuilt: the same tx mines now
  expect((await s.submit(me, [await inviteTx(admin, 2, access, 'fault-fault-fault-1', 60, 1)], T0 + 501)).results[0]).toMatchObject({ result: 'mined' })
  expect((await s.submit(me, ['0x00' as Hex], T0 + 502)).results[0]).toMatchObject({ result: 'refused', code: 'invalid' })
})

test('a dumpState fault after mine answers 503 on submit; a commit fault answers 503 on redeem', async () => {
  const s = await create()
  const { access } = await s.info()
  const inner = (s as unknown as { node: { read: (f: (n: { dumpState: () => Promise<unknown> }) => Promise<void>) => Promise<void> } }).node
  await inner.read(async (n) => { n.dumpState = () => Promise.reject(new Error('dump boom')) })
  const e = await refused(s.submit(me, [await inviteTx(admin, 2, access, 'dump-dump-dump-dump', 60, 1)], T0 + 600))
  expect(e.status).toBe(503)
  expect(e.message).toContain('dump boom')
  // rebuilt: works again, then a commit fault on the claim path
  await s.submit(me, [await inviteTx(admin, 2, access, 'dump-dump-dump-dump', 60, 1)], T0 + 601)
  const store = (s as unknown as { store: { commit: (...a: unknown[]) => void } }).store
  store.commit = () => { throw new Error('disk full') }
  expect((await refused(s.redeem(joiner.address, await claimTx(joiner, 0, 'dump-dump-dump-dump', access), T0 + 602))).status).toBe(503)
})

describe('deploy role', () => {
  const creation = (from: typeof joiner, nonce = 0) => from.signTransaction({ ...tx, nonce, data: '0x600160005260206000f3', gas: 100_000n })
  const ping = (from: typeof joiner) => from.signTransaction({ ...tx, nonce: 0, to: other.address, gas: 21_000n })
  const adminCall = async (s: ChainService, fn: string, args: unknown[]) =>
    s.submit(me, [await admin.signTransaction({ ...tx, nonce: await s.nonceOf(me), to: s.access, data: encodeFunctionData({ abi: ChainAccess.abi, functionName: fn, args } as never), gas: 300_000n })], T0 + 150)
  const reason = `${joiner.address.toLowerCase()} can't deploy contracts on this chain`

  test('writer without deploy: creation refused with the reason, call in the same batch mined', async () => {
    const s = await create()
    await adminCall(s, 'addWriter', [joiner.address])
    const [c, p] = [await creation(joiner), await ping(other)]
    const r = await s.submit(joiner.address, [c, p], T0 + 200)
    expect(r.results[0]).toEqual({ hash: keccak256(c), result: 'refused', code: 'invalid', reason })
    expect(r.results[1]!.result).toBe('mined')
    // a resend of the refused creation is refused again, not mined
    expect((await s.submit(joiner.address, [c], T0 + 201)).results[0]).toMatchObject({ result: 'refused', reason })
  })

  test('deployer creation mined; the admin deploys unlisted; removing deploy refuses again', async () => {
    const s = await create()
    await adminCall(s, 'addWriter', [joiner.address])
    await adminCall(s, 'addDeployer', [joiner.address])
    expect((await s.submit(joiner.address, [await creation(joiner)], T0 + 200)).results[0]!.result).toBe('mined')
    expect((await s.submit(me, [await creation(admin, await s.nonceOf(me))], T0 + 201)).results[0]!.result).toBe('mined')
    await adminCall(s, 'removeDeployer', [joiner.address])
    expect((await s.submit(joiner.address, [await creation(joiner, 1)], T0 + 202)).results[0]).toMatchObject({ result: 'refused', code: 'invalid', reason })
  })

  test('a resend of a mined creation after deploy is removed answers mined; a creation then a call from the same sender: invalid, then nonce', async () => {
    const s = await create()
    await adminCall(s, 'addWriter', [joiner.address])
    await adminCall(s, 'addDeployer', [joiner.address])
    const c = await creation(joiner)
    expect((await s.submit(joiner.address, [c], T0 + 200)).results[0]!.result).toBe('mined')
    await adminCall(s, 'removeDeployer', [joiner.address])
    expect((await s.submit(joiner.address, [c], T0 + 201)).results[0]!.result).toBe('mined')
    const [c2, call2] = [await creation(joiner, 1), await joiner.signTransaction({ ...tx, nonce: 2, to: other.address, gas: 21_000n })]
    const r = await s.submit(joiner.address, [c2, call2], T0 + 202)
    expect(r.results.map((x) => x.result === 'refused' && x.code)).toEqual(['invalid', 'nonce'])
  })

  test('old ChainAccess (previous bytecode) falls back to canWrite', async () => {
    const data = (abi: any, bytecode: Hex, args?: unknown[]) => encodeDeployData({ abi, bytecode, args } as never)
    const access = getContractAddress({ from: admin.address, nonce: 0n })
    const setup = [
      await admin.signTransaction({ ...tx, nonce: 0, data: data(v1.abi, v1.bytecode as Hex), gas: 3_000_000n }),
      await admin.signTransaction({ ...tx, nonce: 1, data: data(Aliases.abi, Aliases.bytecode, [access]), gas: 1_500_000n }),
    ]
    const s = await create(bunSql(), { dump: await freshDump(setup), aliases: getContractAddress({ from: admin.address, nonce: 1n }) })
    await expect((s as any).call(ChainAccess.abi, 'canDeploy', [me])).rejects.toBeDefined()
    await adminCall(s, 'addWriter', [joiner.address])
    expect(await s.acl.canDeploy(joiner.address)).toBe(true)
    expect((await s.submit(joiner.address, [await creation(joiner)], T0 + 200)).results[0]!.result).toBe('mined')
    expect((await s.nodes()).members.find((m) => m.address === joiner.address)).toMatchObject({ role: 'writer', deploy: true })
    expect((await s.nodes()).deployRole).toBe(false)
  })
})
