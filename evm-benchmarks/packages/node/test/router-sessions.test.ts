import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { decodeFunctionResult, encodeDeployData, encodeFunctionData, getContractAddress, keccak256, toBytes, toHex, zeroAddress, type Abi, type Address, type Hex, type LocalAccount } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createNode, type SerializedState } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { Aliases, ChainAccess, KeyGroup, Profile, Session } from '@evmb/contracts'
import { ChainHost, handle, type ChainHandleLike } from '../src/router'
import { NodeClient, NodeError, prepareChain, type SubmitResult } from '../src/client'
import { freshDump } from '../scripts/bootstrap'
import { signRequest } from '../src/auth'
import { siteHash } from '../src/sessions'
import { bunSql } from './bunSql'
import { wasm } from './workload'
import KV from './fixtures/OpenKeyValueStore.json'
import v2 from './ChainAccess.v2.json'

const acct = (n: string) => privateKeyToAccount(keccak256(toBytes(n)))
const X = acct('ses-stranger'), A = acct('ses-admin'), S = acct('ses-key'), S2 = acct('ses-key-nowrite'), S3 = acct('ses-key-revoked'), W = acct('ses-writer')
const lc = (a: string) => a.toLowerCase()
const kvAbi = KV.abi as Abi
const txBase = { type: 'eip1559', maxFeePerGas: 0n, maxPriorityFeePerGas: 0n, chainId: 31337, gas: 5_000_000n } as const
const nowS = () => Math.floor(Date.now() / 1000)

let dump: SerializedState
const prep = async (a: LocalAccount) => { const p = await prepareChain(a, dump); return [p.dump, p.aliases] as const }
beforeAll(async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  dump = await node.dumpState()
  await node.dispose()
})
afterAll(() => { setSystemTime() })

/** One chain on an in-process ChainHost, with signed-request helpers. */
function chain(id: string) {
  const hosts = new Map<string, ChainHost>()
  const chainHost = (cid: string): ChainHandleLike => {
    let h = hosts.get(cid)
    if (!h) hosts.set(cid, (h = new ChainHost(bunSql(), wasm, { rootAdmin: A.address, chain: chainHost })))
    return h
  }
  const host = chainHost(id) as ChainHost
  const send = async (who: LocalAccount, method: string, path: string, body = '') => {
    const u = new URL(`/chains/${id}${path}`, 'http://x')
    return host.serve({ method, url: u.href, body, ...(await signRequest(who, method, u, body)), ip: 'x' })
  }
  const nonceOf = (who: LocalAccount) => host.service!.nonceOf(who.address)
  const sign = async (who: LocalAccount, to: Address | undefined, data: Hex, nonce?: number) => who.signTransaction({ ...txBase, nonce: nonce ?? (await nonceOf(who)), to, data })
  const submit = async (who: LocalAccount, txs: Hex[]) => {
    const r = await send(who, 'POST', '/submit', JSON.stringify({ txs }))
    return r.status === 200 ? (r.body as SubmitResult).results : r
  }
  /** A tx from A, mined. */
  const asA = async (to: Address | undefined, data: Hex) => {
    const [r] = (await submit(A, [await sign(A, to, data)])) as SubmitResult['results']
    expect(r).toMatchObject({ result: 'mined' })
    expect((r as { reverted?: string }).reverted).toBeUndefined()
  }
  const deploy = async (c: { abi: unknown; bytecode: unknown }, args?: unknown[]) => {
    const at = getContractAddress({ from: A.address, nonce: BigInt(await nonceOf(A)) })
    await asA(undefined, encodeDeployData({ abi: c.abi as Abi, bytecode: c.bytecode as Hex, args } as never))
    return at
  }
  const fn = (abi: unknown, functionName: string, args: unknown[] = []) => encodeFunctionData({ abi: abi as Abi, functionName, args } as never)
  const call = (who: LocalAccount, to: string, data: string) => send(who, 'POST', '/call', JSON.stringify({ to, data }))
  return { host, send, sign, submit, asA, deploy, fn, call, chainHost }
}

const set = (k: string, v: string) => encodeFunctionData({ abi: kvAbi, functionName: 'set', args: [k, v] })
const get = (k: string) => encodeFunctionData({ abi: kvAbi, functionName: 'get', args: [k] })
const creation = encodeDeployData({ abi: kvAbi, bytecode: KV.bytecode as Hex })
const refused = (reason: string) => ({ result: 'refused', code: 'invalid', reason })

describe('sessions on', () => {
  const c = chain('ses')
  let access: Address, ses: Address, T1: Address, T2: Address, T3: Address, expiry: number, revertedTx: Hex
  const approve = (key: LocalAccount, chainWrite: boolean, grants: { target: Address; read: boolean; write: boolean }[], exp = expiry) =>
    c.asA(ses, c.fn(Session.abi, 'approve', [key.address, siteHash('http://localhost:5180', key.address), BigInt(exp), chainWrite, grants]))

  beforeAll(async () => {
    expect((await c.host.create('ses', ...(await prep(A)))).status).toBe(201)
    access = c.host.service!.access
    const kg = await c.deploy(KeyGroup, [A.address, toHex(crypto.getRandomValues(new Uint8Array(32))), zeroAddress])
    const profile = await c.deploy(Profile, [kg])
    ses = await c.deploy(Session, [profile, toHex(crypto.getRandomValues(new Uint8Array(32)))])
    await c.asA(access, c.fn(ChainAccess.abi, 'setSessions', [ses]))
    ;[T1, T2, T3] = [await c.deploy(KV), await c.deploy(KV), await c.deploy(KV)]
    for (const t of [T1, T2, T3]) await c.asA(t, set('k', 'v'))
    await c.asA(access, c.fn(ChainAccess.abi, 'addWriter', [W.address]))
    expiry = nowS() + 3600
    const grants = [{ target: T1, read: true, write: true }, { target: T2, read: true, write: false }]
    await approve(S, true, grants)
    await approve(S2, false, grants)
    await approve(S3, true, grants)
    // a mined tx that reverted with a reason, on a target no session is granted
    revertedTx = await c.sign(A, ses, c.fn(Session.abi, 'revoke', [X.address]))
    expect(await c.submit(A, [revertedTx])).toMatchObject([{ result: 'mined', reverted: 'no such session' }])
  })

  test("a stranger's resend of a mined, reverted tx is refused: no block, no revert reason", async () => {
    expect(await c.submit(X, [revertedTx])).toEqual([{ hash: keccak256(revertedTx), ...refused(`${lc(X.address)} can't write to ${lc(ses)} on this chain`) }] as never)
  })

  test('a session tx carrying a 7702 authorization is refused', async () => {
    const authorization = await S.signAuthorization({ contractAddress: T1, chainId: 31337, nonce: (await c.host.service!.nonceOf(S.address)) + 1 })
    const t = await S.signTransaction({ ...txBase, type: 'eip7702', nonce: await c.host.service!.nonceOf(S.address), to: T1, data: set('z', '1'), authorizationList: [authorization] })
    expect(await c.submit(S, [t])).toMatchObject([refused(`${lc(S.address)} can't send authorizations on this chain`)])
  })

  test('a session key writes to a granted target', async () => {
    expect(await c.submit(S, [await c.sign(S, T1, set('a', '1'))])).toMatchObject([{ result: 'mined' }])
  })

  test('one submit: granted tx mined, ungranted write and creation refused per tx (RF2)', async () => {
    const n = await c.host.service!.nonceOf(S.address)
    const r = await c.submit(S, [await c.sign(S, T1, set('b', '2'), n), await c.sign(S, T2, set('b', '2'), n + 1), await c.sign(S, undefined, creation, n + 2)])
    expect(r).toMatchObject([{ result: 'mined' }, refused(`${lc(S.address)} can't write to ${lc(T2)} on this chain`), refused(`${lc(S.address)} can't deploy contracts on this chain`)])
  })

  test('POST call: granted read → result; ungranted 403; revert 422; bad body 400', async () => {
    const r = await c.call(S, T2, get('k'))
    expect(r.status).toBe(200)
    expect(decodeFunctionResult({ abi: kvAbi, functionName: 'get', data: (r.body as { result: Hex }).result })).toBe('v')
    expect(await c.call(S, T3, get('k'))).toEqual({ status: 403, body: { error: `${lc(S.address)} can't read ${lc(T3)} on this chain` } })
    expect((await c.call(S, T2, '0xdeadbeef')).status).toBe(422)
    expect(await c.call(S, 'x', get('k'))).toEqual({ status: 400, body: { error: 'to must be an address' } })
    expect(await c.call(S, T2, 'zz')).toEqual({ status: 400, body: { error: 'data must be hex' } })
    // a zero target is never asked of the Session
    expect((await c.call(S, '0x0000000000000000000000000000000000000000', '0x')).status).toBe(403)
  })

  test('NodeClient.call over HTTP: result, and the worker error text on refusal', async () => {
    const srv = Bun.serve({ port: 0, fetch: (q) => handle(q, { chain: c.chainHost }) })
    try {
      const cl = new NodeClient(`http://localhost:${srv.port}`, S)
      expect(decodeFunctionResult({ abi: kvAbi, functionName: 'get', data: await cl.call('ses', T1, get('a')) })).toBe('1')
      const e = (await cl.call('ses', T3, get('k')).catch((x) => x)) as NodeError
      expect([e.status, e.error]).toEqual([403, `${lc(S.address)} can't read ${lc(T3)} on this chain`])
    } finally { srv.stop(true) }
  })

  test('a session never widens chain-wide reads (RF3)', async () => {
    for (const p of ['/state', '/blocks?after=0', '/subscribe', '/nodes', ''])
      expect((await c.send(S, 'GET', p)).status).toBe(403)
  })

  test('chainWrite false: the write is refused, the call allowed', async () => {
    expect(await c.submit(S2, [await c.sign(S2, T1, set('c', '3'))])).toMatchObject([refused(`${lc(S2.address)} can't write to ${lc(T1)} on this chain`)])
    expect((await c.call(S2, T1, get('k'))).status).toBe(200)
  })

  test('a chain writer (admin, writer) still writes and calls anything', async () => {
    for (const who of [A, W]) {
      expect(await c.submit(who, [await c.sign(who, T3, set('w', '1'))])).toMatchObject([{ result: 'mined' }])
      expect((await c.call(who, T3, get('w'))).status).toBe(200)
    }
  })

  test('after revoke: refused', async () => {
    expect(await c.submit(S3, [await c.sign(S3, T1, set('d', '4'))])).toMatchObject([{ result: 'mined' }])
    await c.asA(ses, c.fn(Session.abi, 'revoke', [S3.address]))
    expect(await c.submit(S3, [await c.sign(S3, T1, set('d', '5'))])).toMatchObject([refused(`${lc(S3.address)} can't write to ${lc(T1)} on this chain`)])
    expect((await c.call(S3, T1, get('k'))).status).toBe(403)
  })

  // last: moves the clock forward
  test('expired on the worker clock with no block mined since → refused at submit and call (RF1)', async () => {
    const head = c.host.service!.head().number
    setSystemTime(new Date((expiry + 1) * 1000))
    expect(await c.submit(S, [await c.sign(S, T1, set('e', '6'))])).toMatchObject([refused(`${lc(S.address)} can't write to ${lc(T1)} on this chain`)])
    expect((await c.call(S, T1, get('k'))).status).toBe(403)
    // an expired key's resend of a mined, reverted tx: refused, no revert reason
    expect(await c.submit(S, [revertedTx])).toEqual([{ hash: keccak256(revertedTx), ...refused(`${lc(S.address)} can't write to ${lc(ses)} on this chain`) }] as never)
    expect(c.host.service!.head().number).toBe(head)
  })
})

describe('sessions off', () => {
  test('old ChainAccess (no canCall): a non-writer is not a writer, as today; a reader calls through canRead', async () => {
    const c = chain('old')
    const access = getContractAddress({ from: A.address, nonce: 0n })
    const data = (abi: unknown, bytecode: unknown, args?: unknown[]) => encodeDeployData({ abi: abi as Abi, bytecode: bytecode as Hex, args } as never)
    const setup = [
      await A.signTransaction({ ...txBase, nonce: 0, data: data(v2.abi, v2.bytecode), gas: 3_000_000n }),
      await A.signTransaction({ ...txBase, nonce: 1, data: data(Aliases.abi, Aliases.bytecode, [access]), gas: 3_000_000n }),
    ]
    expect((await c.host.create('old', await freshDump(setup), getContractAddress({ from: A.address, nonce: 1n }))).status).toBe(201)
    const T = await c.deploy(KV)
    expect(await c.host.service!.acl.canCall(lc(S.address) as Address, T, true, nowS())).toBeNull()
    expect(await c.submit(S, [await c.sign(S, T, set('a', '1'))])).toEqual({ status: 403, body: { error: `${lc(S.address)} is not a writer on this chain` } })
    expect((await c.call(A, T, get('a'))).status).toBe(200)
    expect((await c.call(S, T, get('a'))).status).toBe(403)
  })

  test('sessions set to a non-contract: canCall reverts → refused per tx, not a fault; the admin is unaffected', async () => {
    const c = chain('eoa')
    expect((await c.host.create('eoa', ...(await prep(A)))).status).toBe(201)
    const T = await c.deploy(KV)
    await c.asA(c.host.service!.access, c.fn(ChainAccess.abi, 'setSessions', [W.address]))
    expect(await c.submit(S, [await c.sign(S, T, set('a', '1'))])).toMatchObject([refused(`${lc(S.address)} can't write to ${lc(T)} on this chain`)])
    expect((await c.call(S, T, get('a'))).status).toBe(403)
    expect(await c.submit(A, [await c.sign(A, T, set('a', '1'))])).toMatchObject([{ result: 'mined' }])
  })
})
