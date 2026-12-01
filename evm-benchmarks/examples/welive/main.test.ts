import { afterAll, beforeAll, expect, test } from 'bun:test'
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, toBytes, toHex, zeroAddress, type Abi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import * as node from '../../packages/node/src'
import { ChainAccess, KeyGroup, Profile, Session } from '../../packages/contracts'
import { parseSessionRequest, siteHash } from '../../packages/node/src/sessions'
import { bunSql } from '../../packages/node/test/bunSql'
import kv from '../../packages/node/test/fixtures/OpenKeyValueStore.json'
import { wasm } from '../../packages/node/test/workload'
import { abiHash, createSessions, createWallets, WalletError, type Wallet } from '../../packages/signer/src'
import { memoryWallet } from '../../packages/signer/src/memory'
import { acceptReply, buildRequest, grantRequest, KV, page, site, trackedWallet } from './main'
import { bundle } from './serve'

const key = '0x1111111111111111111111111111111111111111'
const reply = { type: 'evmb:session', v: 1, id: 'p', node: 'n', chain: 'c', contract: key, expiry: 1, chainWrite: true }

test('the inline ABI hashes as the OpenKeyValueStore fixture; buildRequest is a valid request for it', () => {
  expect(abiHash(KV)).toBe(abiHash(kv.abi as Abi))
  const r = buildRequest(key, 3600)
  expect(parseSessionRequest(r)).toEqual(r)
  expect(r.want).toEqual({ name: 'OpenKeyValueStore', abiHash: abiHash(kv.abi as Abi), market: 'open-kv' })
})

test('acceptReply takes only the app origin and the pending id', () => {
  const app = 'http://localhost:5174'
  expect(acceptReply('p', { origin: app, data: reply }, app)).toEqual(reply as never)
  expect(acceptReply('p', { origin: 'http://evil.test', data: reply }, app)).toBeNull()
  expect(acceptReply('other', { origin: app, data: reply }, app)).toBeNull()
  expect(acceptReply('p', { origin: app, data: { ...reply, type: 'x' } }, app)).toBeNull()
})

test("the page's bundle, built as serve.ts builds it, has no @evmb code (Review Focus 4)", async () => {
  const js = await bundle()
  const sources = [...js.matchAll(/^\/\/ (\S+\.[cm]?[jt]s)$/gm)].map(m => m[1])
  expect(sources.length).toBeGreaterThan(0)
  for (const s of sources) expect(s).not.toMatch(/packages\/(?!signer\/src|wallet-window\/src)|@evmb/)
  for (const s of ['@evmb', 'NodeClient', 'prepareChain', 'recoverSigner']) expect(js).not.toContain(s)
})

/** The page over fake elements and storage; `wallet` counts its grants. */
function fakePage(wallet: Wallet, live: boolean, saved?: object) {
  const els: Record<string, { textContent: string; value: string; onclick?: () => unknown }> = {}
  const $ = (id: string) => (els[id] ??= { textContent: '', value: '' })
  const kv = new Map<string, string>()
  if (saved) kv.set('welive-session', JSON.stringify(saved)), kv.set('welive-key', (saved as { key: string }).key)
  const storage = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) }
  const calls = { prime: 0, popup: 0, grant: 0 }
  const counted: Wallet = { ...wallet, grant: r => (calls.grant++, wallet.grant(r)) }
  page({ $: $ as never, wallet: counted, live: () => live, prime: () => void calls.prime++, storage, popup: () => (calls.popup++, null) })
  return { $, calls }
}

test('Connect with the wallet not live opens nothing and says Connect wallet first.', async () => {
  let opened = 0
  const link = Object.assign(async () => { opened++; throw new Error('opened') }, { prime: () => void opened++ })
  const w = trackedWallet(link)
  expect(w.live()).toBe(false)
  const p = fakePage(w.wallet, w.live())
  p.$('keys').value = '0x2222222222222222222222222222222222222222'
  p.$('connect').onclick!()
  expect(p.$('out').textContent).toBe('Connect wallet first.')
  expect([opened, p.calls.prime, p.calls.popup]).toEqual([0, 0, 0])
})

// The flow against an in-process worker: a memory wallet's key, approved by the chain's Session on one KV store, signs only
// through a narrow wallet grant.
const admin = privateKeyToAccount(keccak256(toBytes('welive-admin')))
const paths: string[] = []
let srv: ReturnType<typeof Bun.serve>, url: string, access: Address
beforeAll(async () => {
  const hosts = new Map<string, node.ChainHost>()
  const chain = (id: string): node.ChainHandleLike => {
    let h = hosts.get(id)
    if (!h) hosts.set(id, (h = new node.ChainHost(bunSql(), wasm, { rootAdmin: admin.address, chain })))
    return h
  }
  srv = Bun.serve({ port: 0, fetch: (r) => { paths.push(new URL(r.url).pathname); return node.handle(r, { chain }) } })
  url = `http://localhost:${srv.port}`
  await new node.NodeClient(url, admin).createChain(await node.prepareChain(admin))
  access = (await new node.NodeClient(url).health()).root!.access
})
afterAll(() => srv.stop(true))

const asAdmin = async (to: Address | undefined, data: Hex) => {
  const c = new node.NodeClient(url, admin)
  const nonce = await c.nonce('root')
  const raw = await admin.signTransaction({ type: 'eip1559', chainId: 31337, nonce, to, data, gas: 5_000_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })
  const r = (await c.submit('root', [raw])).results[0]
  expect(r).toMatchObject({ result: 'mined' })
  expect((r as { reverted?: string }).reverted).toBeUndefined()
  return getContractAddress({ from: admin.address, nonce: BigInt(nonce) })
}
const deploy = (c: { abi: unknown; bytecode: unknown }, args?: unknown[]) => asAdmin(undefined, encodeDeployData({ abi: c.abi as Abi, bytecode: c.bytecode as Hex, args } as never))
const fn = (abi: unknown, functionName: string, args: unknown[]) => encodeFunctionData({ abi: abi as Abi, functionName, args } as never)
const rand32 = () => toHex(crypto.getRandomValues(new Uint8Array(32)))

test('set then get through a wallet session; a write to another contract is refused out-of-scope by the wallet', async () => {
  const [mine, other] = [await deploy(kv), await deploy(kv)]
  const mem = memoryWallet()
  // the chain's Session approves the wallet key on `mine` alone, as the app's ?approve does
  const ses = await deploy(Session, [await deploy(Profile, [await deploy(KeyGroup, [admin.address, rand32(), zeroAddress])]), rand32()])
  await asAdmin(access, fn(ChainAccess.abi, 'setSessions', [ses]))
  const expiry = Math.floor(Date.now() / 1000) + 3600
  await asAdmin(ses, fn(Session.abi, 'approve', [mem.held, siteHash('http://localhost:5180', mem.held), BigInt(expiry), true, [{ target: mine, read: true, write: true }]]))

  const wallets = createWallets()
  wallets.register('mem', mem.wallet)
  const sessions = createSessions(wallets)
  const saved = { ...reply, node: url, chain: 'root', contract: mine, expiry, key: mem.held }
  const s = await sessions.choose('mem', grantRequest(saved as never, mem.held))
  expect(s.grant.scope).toMatchObject({ chain: 'root', chainId: 31337, contract: mine, functions: ['0x' + keccak256(toBytes('set(string,string)')).slice(2, 10)] })

  const w = site(url, 'root', s.account)
  expect(await w.set(mine, 'a', '1')).toMatch(/^sent in block \d+$/)
  expect(await w.set(mine, 'a', '2')).toMatch(/^sent in block \d+$/)
  expect(await w.get(mine, 'a')).toBe('"2"')

  const submits = paths.filter(p => p.endsWith('/submit')).length
  const e = await w.write(other, encodeFunctionData({ abi: KV, functionName: 'set', args: ['a', '1'] })).catch(x => x)
  expect(e).toBeInstanceOf(WalletError)
  expect(e.code).toBe('out-of-scope')
  expect(paths.filter(p => p.endsWith('/submit')).length).toBe(submits)

  // the page: a double click on Get with no current session asks the wallet once, primed in the click
  const p = fakePage(mem.wallet, false, saved)
  p.$('k').value = 'a'
  await Promise.all([p.$('get').onclick!(), p.$('get').onclick!()])
  expect(p.$('out').textContent).toBe('"2"')
  expect([p.calls.grant, p.calls.prime]).toEqual([1, 1])
})
