import { afterAll, beforeAll, expect, test } from 'bun:test'
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, parseAbi, toBytes, type Abi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import * as node from '../../packages/node/src'
import { parseSessionRequest } from '../../packages/node/src/sessions'
import { bunSql } from '../../packages/node/test/bunSql'
import kv from '../../packages/node/test/fixtures/OpenKeyValueStore.json'
import { wasm } from '../../packages/node/test/workload'
import { abiHash, createSessions, createWallets, WalletError } from '../../packages/signer/src'
import { memoryWallet } from '../../packages/signer/src/memory'
import { acceptReply, buildRequest, grantRequest, KV, site } from './main'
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

// The flow against an in-process worker: a memory wallet's key, a chain writer, signs only through a narrow session grant.
const admin = privateKeyToAccount(keccak256(toBytes('welive-admin')))
const ACCESS = parseAbi(['function addWriter(address)'])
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
  expect((await c.submit('root', [raw])).results[0]).toMatchObject({ result: 'mined' })
  return getContractAddress({ from: admin.address, nonce: BigInt(nonce) })
}

test('set then get through a wallet session; a write to another contract is refused out-of-scope by the wallet', async () => {
  const deployKv = () => asAdmin(undefined, encodeDeployData({ abi: kv.abi as Abi, bytecode: kv.bytecode as Hex }))
  const [mine, other] = [await deployKv(), await deployKv()]
  const mem = memoryWallet()
  await asAdmin(access, encodeFunctionData({ abi: ACCESS, functionName: 'addWriter', args: [mem.held] }))

  const wallets = createWallets()
  wallets.register('mem', mem.wallet)
  const sessions = createSessions(wallets)
  const s = await sessions.choose('mem', grantRequest({ ...reply, node: url, chain: 'root', contract: mine } as never, mem.held))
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
})
