import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { encodeDeployData, encodeFunctionData, getAddress, getContractAddress, keccak256, toBytes, toHex, type Abi, type Address, type Hex, type LocalAccount } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createNode, type SerializedState } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { Aliases, ChainAccess, KeyGroup, Onboarding } from '@evmb/contracts'
import { ChainHost, handle, type ChainHandleLike } from '../src/router'
import { NodeClient, NodeError, mined, prepareChain } from '../src/client'
import { ensureRootIdentity } from '../src/onboarding'
import { bunSql } from './bunSql'
import { wasm } from './workload'
import { freshDump } from '../scripts/bootstrap'
import v3 from './ChainAccess.v3.json'

const acct = (n: string) => privateKeyToAccount(keccak256(toBytes(n)))
const root = acct('ri-root'), B = acct('ri-b'), old = acct('ri-old')
const txBase = { type: 'eip1559', chainId: 31337, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n } as const
const err = (p: Promise<unknown>) => p.then(() => ({ status: 200, error: '' }), (e) => ({ status: (e as NodeError).status, error: (e as NodeError).error }))
const lc = (a: string) => a.toLowerCase()

/** An in-process worker whose ROOT_ADMIN is `admin`. */
function worker(admin: LocalAccount) {
  const hosts = new Map<string, ChainHost>()
  const chainHost = (id: string): ChainHandleLike => {
    let h = hosts.get(id)
    if (!h) hosts.set(id, (h = new ChainHost(bunSql(), wasm, { rootAdmin: admin.address, chain: chainHost })))
    return h
  }
  const srv = Bun.serve({ port: 0, fetch: (r) => handle(r, { chain: chainHost }) })
  const as = (a: LocalAccount) => new NodeClient(`http://localhost:${srv.port}`, a)
  const svc = () => hosts.get('root')!.service as any
  return { as, svc, stop: () => srv.stop(true) }
}

let dump: SerializedState
const servers: { stop(): void }[] = []
beforeAll(async () => {
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  dump = await node.dumpState()
  await node.dispose()
})
afterAll(() => { for (const s of servers) s.stop() })

describe('ensureRootIdentity', () => {
  const w = worker(root)
  servers.push(w)
  const send = async (who: LocalAccount, to: Address | undefined, data: Hex) => {
    const c = w.as(who)
    return c.submit('root', [await who.signTransaction({ ...txBase, nonce: await c.nonce('root'), to, data, gas: 5_000_000n })])
  }
  let me: Address, onboarding: Address

  test('an empty worker: root is born with me, profile, sessions and onboarding; admin is me', async () => {
    await w.as(root).createChain(await prepareChain(root, dump))
    const out = await ensureRootIdentity(w.as(root), root)
    const health = (await w.as(root).health()).root!
    const s = w.svc()
    const aliases = await s.call(Aliases.abi, 'all', [], s.aliases) as { name: string; target: Address; recipe: string }[]
    const by = (n: string) => aliases.find((a) => a.name === n)!
    me = by('me').target
    onboarding = by('onboarding').target
    expect(lc(health.admin)).toBe(lc(me))
    expect(health.onboarding).toBe(onboarding)
    expect(out).toEqual({ admin: me, onboarding })
    for (const [n, id] of [['me', 'key-group'], ['profile', 'profile'], ['sessions', 'sessions'], ['onboarding', 'onboarding']])
      expect(by(n).recipe).toMatch(new RegExp(`^builtin:${id};sha256=[0-9a-f]{64}$`))
    expect(lc(await s.call(ChainAccess.abi, 'sessions'))).toBe(lc(by('sessions').target))
    // the recorded params are the args it was deployed with: [me, salt]
    expect(JSON.parse((await s.call(Aliases.abi, 'get', [by('onboarding').name], s.aliases) as { params: string }).params)).toEqual([me, expect.stringMatching(/^0x[0-9a-f]{64}$/)])
    expect(lc(await s.call(Onboarding.abi, 'issuers', [], onboarding))).toBe(lc(me))
  })

  test('a second call sends nothing and returns the same', async () => {
    const head = (await w.as(root).health()).root!.head
    expect(await ensureRootIdentity(w.as(root), root)).toEqual({ admin: me, onboarding })
    expect((await w.as(root).health()).root!.head).toBe(head)
  })

  test('root adds B to me, B removes root: a rerun as root sends nothing and still answers', async () => {
    mined(await send(root, me, encodeFunctionData({ abi: KeyGroup.abi, functionName: 'add', args: [B.address] })))
    mined(await send(B, me, encodeFunctionData({ abi: KeyGroup.abi, functionName: 'remove', args: [root.address] })))
    const head = (await w.as(B).health()).root!.head
    expect(await ensureRootIdentity(w.as(root), root)).toEqual({ admin: me, onboarding })
    expect((await w.as(B).health()).root!.head).toBe(head)
  })

  test('the removed root key reads, lists and writes nothing; B does all of it', async () => {
    expect((await err(w.as(root).state('root'))).status).toBe(403)
    expect(await err(w.as(root).codes())).toEqual({ status: 403, error: 'only the root admin can list codes' })
    const tx = await root.signTransaction({ ...txBase, nonce: 0, to: B.address, data: '0x', gas: 100_000n })
    // root has sessions on, so a non-writer's submit is refused per tx (as any session-less key's), not a 403
    const head = (await w.as(B).health()).root!.head
    expect((await w.as(root).submit('root', [tx])).results).toMatchObject([{ result: 'refused', reason: `${lc(root.address)} can't write to ${lc(B.address)} on this chain` }])
    expect((await w.as(B).health()).root!.head).toBe(head)
    expect(Array.isArray(await w.as(B).codes())).toBe(true)
    mined(await send(B, me, encodeFunctionData({ abi: KeyGroup.abi, functionName: 'isMember', args: [B.address] })))
    mined(await send(B, undefined, encodeDeployData({ abi: KeyGroup.abi, bytecode: KeyGroup.bytecode, args: [B.address, toHex(crypto.getRandomValues(new Uint8Array(32)))] } as never)))
    // B, a key of me, registers an alias on root (Aliases asks ChainAccess.isAdmin)
    mined(await send(B, w.svc().aliases, encodeFunctionData({ abi: Aliases.abi, functionName: 'register', args: ['b-alias', me, '', '', '0x0000000000000000000000000000000000000000'] })))
  })

  test('GET nodes as B: admin is me, the admin members are exactly [B]', async () => {
    const v = await w.as(B).nodes('root')
    expect(lc(v.admin)).toBe(lc(me))
    expect(v.members.filter((m) => m.role === 'admin').map((m) => m.address)).toEqual([getAddress(B.address)])
    expect(v.members.find((m) => m.role === 'admin')!.deploy).toBe(true)
    expect(v.members.some((m) => lc(m.address) === lc(me))).toBe(false)
  })
})

describe('an old root (ChainAccess v3, no root identity)', () => {
  const w = worker(old)
  servers.push(w)

  test('its plain admin lists codes, and is the one admin member', async () => {
    const access = getContractAddress({ from: old.address, nonce: 0n })
    const data = (abi: unknown, bytecode: unknown, args?: unknown[]) => encodeDeployData({ abi: abi as Abi, bytecode: bytecode as Hex, args } as never)
    const setup = [
      await old.signTransaction({ ...txBase, nonce: 0, data: data(v3.abi, v3.bytecode), gas: 3_000_000n }),
      await old.signTransaction({ ...txBase, nonce: 1, data: data(Aliases.abi, Aliases.bytecode, [access]), gas: 1_500_000n }),
    ]
    await w.as(old).createChain({ dump: await freshDump(setup), aliases: getContractAddress({ from: old.address, nonce: 1n }) })
    expect(Array.isArray(await w.as(old).codes())).toBe(true)
    expect((await w.as(B).nodes('root').catch((e) => e)).status).toBe(403)
    const v = await w.as(old).nodes('root')
    expect(v.members.filter((m) => m.role === 'admin').map((m) => m.address)).toEqual([getAddress(old.address)])
    expect((await w.svc().acl.list()).admins).toEqual([getAddress(old.address)])
  })
})
