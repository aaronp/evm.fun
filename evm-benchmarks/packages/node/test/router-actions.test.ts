import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, toBytes, toHex, type Address, type Hex, type LocalAccount } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createNode, type SerializedState } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { Aliases, KeyGroup } from '@evmb/contracts'
import { ChainHost, handle, type ChainHandleLike } from '../src/router'
import { NodeClient, NodeError, mined, setupTxs } from '../src/client'
import { ensureRootIdentity } from '../src/onboarding'
import { bunSql } from './bunSql'
import { wasm } from './workload'

const acct = (n: string) => privateKeyToAccount(keccak256(toBytes(n)))
const root = acct('act-root'), B = acct('act-b'), S = acct('act-stranger')
const txBase = { type: 'eip1559', chainId: 31337, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n } as const
const lc = (a: string) => a.toLowerCase()
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const types = { Action: [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] } as const
const addB = encodeFunctionData({ abi: KeyGroup.abi, functionName: 'add', args: [B.address, 'secp256k1', 'b', ''] })

let dump: SerializedState
beforeAll(async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  dump = await node.dumpState()
  await node.dispose()
})

const servers: { stop(): void }[] = []
afterAll(() => { for (const s of servers) s.stop() })
function worker() {
  const hosts = new Map<string, ChainHost>()
  const chainHost = (id: string): ChainHandleLike => {
    let h = hosts.get(id)
    if (!h) hosts.set(id, (h = new ChainHost(bunSql(), wasm, { rootAdmin: root.address, chain: chainHost })))
    return h
  }
  const srv = Bun.serve({ port: 0, fetch: (r) => handle(r, { chain: chainHost }) })
  servers.push(srv)
  return { as: (a: LocalAccount) => new NodeClient(`http://localhost:${srv.port}`, a), svc: () => hosts.get('root')!.service as any }
}

/** `who` submits `txs` (to, data, value?) in one request. */
async function sendAll(w: ReturnType<typeof worker>, who: LocalAccount, txs: [Address | undefined, Hex, bigint?][]) {
  const c = w.as(who)
  const n = await c.nonce('root')
  return c.submit('root', await Promise.all(txs.map(([to, data, value], i) => who.signTransaction({ ...txBase, nonce: n + i, to, data, value, gas: 5_000_000n }))))
}
/** Init code for a contract whose runtime is a lone STOP: every call, act-prefixed or not, hits its "fallback" and succeeds. */
const FALLBACK = '0x600060005360016000f3' as Hex
/** `root` deploys `data` (a creation); its address. */
async function deploy(w: ReturnType<typeof worker>, data: Hex): Promise<Address> {
  mined(await sendAll(w, root, [[undefined, data]]))
  return getContractAddress({ from: root.address, nonce: BigInt((await w.as(root).nonce('root')) - 1) })
}
const err = (p: Promise<unknown>) => p.then(() => 0, (e) => (e as NodeError).status)

/** `signer`'s signed Action for `data` to the KeyGroup at `kg`, as `act(...)` calldata (EIP-5267 domain read from the contract). */
async function act(w: ReturnType<typeof worker>, signer: LocalAccount, kg: Address, data: Hex, bad = false): Promise<Hex> {
  const [, name, version, chainId, verifyingContract, salt] = await w.svc().call(KeyGroup.abi, 'eip712Domain', [], kg)
  const message = { data, nonce: salt_(), deadline: BigInt(Math.floor(Date.now() / 1000) + 3600) }
  const sig = bad ? (`0x${'ab'.repeat(65)}` as Hex) : await signer.signTypedData({ domain: { name, version, chainId, verifyingContract, salt }, types, primaryType: 'Action', message })
  return encodeFunctionData({ abi: KeyGroup.abi, functionName: 'act', args: [message, sig] })
}
const salt_ = () => salt() as Hex

describe('root identity (sessions on): a stranger submits signed actions', () => {
  const w = worker()
  let me: Address, aliases: Address
  beforeAll(async () => {
    await w.as(root).createChain({ dump, setup: await setupTxs(root, 0, 31337) })
    await ensureRootIdentity(w.as(root), root)
    aliases = w.svc().aliases
    me = (await w.svc().call(Aliases.abi, 'get', ['me'], aliases)).target
  })
  const isMember = (a: Address) => w.svc().call(KeyGroup.abi, 'isMember', [a], me)

  test("S's act carrying the root key's signed add(B) is mined, B is a member", async () => {
    expect(await isMember(B.address)).toBe(false)
    const r = await sendAll(w, S, [[me, await act(w, root, me, addB)]])
    mined(r)
    expect(await isMember(B.address)).toBe(true)
  })

  test('[act, plain write]: the act is mined, the write refused per tx', async () => {
    const add = encodeFunctionData({ abi: KeyGroup.abi, functionName: 'add', args: [S.address, 'secp256k1', 's', ''] })
    const r = await sendAll(w, S, [[me, await act(w, root, me, add)], [aliases, '0x']])
    expect(r.results).toMatchObject([{ result: 'mined' }, { result: 'refused', reason: `${lc(S.address)} can't write to ${lc(aliases)} on this chain` }])
    expect(await isMember(S.address)).toBe(true)
  })

  test('a bad signature reverts (not 403)', async () => {
    const r = await sendAll(w, S, [[me, await act(w, root, me, addB, true)]])
    expect(r.results).toMatchObject([{ result: 'mined', reverted: 'bad signature' }])
  })

  test("an act-prefixed tx to a contract's fallback is refused", async () => {
    const fb = await deploy(w, FALLBACK), T = acct('act-nobody') // not S: S is a member of root's identity by now
    const r = await sendAll(w, T, [[fb, await act(w, root, me, addB)]])
    expect(r.results).toMatchObject([{ result: 'refused', reason: `${lc(T.address)} can't write to ${lc(fb)} on this chain` }])
  })

  test('a creation is still refused', async () => {
    const data = encodeDeployData({ abi: KeyGroup.abi, bytecode: KeyGroup.bytecode, args: [S.address, 'secp256k1', 'x', '', salt()] } as never)
    const r = await sendAll(w, acct('act-nobody'), [[undefined, data]])
    expect(r.results).toMatchObject([{ result: 'refused', reason: expect.stringContaining("can't deploy") }])
  })
})

describe('sessions off', () => {
  const w = worker()
  let kg: Address, fb: Address
  beforeAll(async () => {
    await w.as(root).createChain({ dump, setup: await setupTxs(root, 0, 31337) })
    kg = await deploy(w, encodeDeployData({ abi: KeyGroup.abi, bytecode: KeyGroup.bytecode, args: [root.address, 'secp256k1', 'g', '', salt()] } as never))
    fb = await deploy(w, FALLBACK)
  })

  test("a non-writer's act-prefixed tx to a contract's fallback is 403", async () => {
    expect(await err(sendAll(w, S, [[fb, await act(w, root, kg, addB)]]))).toBe(403)
  })

  test('an act with value > 0 is 403', async () => {
    expect(await err(sendAll(w, S, [[kg, await act(w, root, kg, addB), 1n]]))).toBe(403)
  })

  test('a non-writer batch with no act is 403, with an act it is admitted', async () => {
    expect(await err(sendAll(w, S, [[w.svc().aliases, '0x']]))).toBe(403)
    const r = await sendAll(w, S, [[kg, await act(w, root, kg, addB)], [w.svc().aliases, '0x']])
    expect(r.results).toMatchObject([{ result: 'mined' }, { result: 'refused' }])
    expect(await w.svc().call(KeyGroup.abi, 'isMember', [B.address], kg)).toBe(true)
  })
})
