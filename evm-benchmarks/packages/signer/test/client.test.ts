// chainClient against an in-process worker: the worker accepts its signed requests, so both sides share one auth format.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { decodeFunctionResult, encodeFunctionData, keccak256, parseAbi, toBytes, type Address } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import * as node from '../../node/src'
import { bunSql } from '../../node/test/bunSql'
import { wasm } from '../../node/test/workload'
import * as signer from '../src'
import { chainClient, NodeError } from '../src'

const admin = privateKeyToAccount(keccak256(toBytes('signer-client-admin')))
const ACCESS = parseAbi(['function admin() view returns (address)', 'function addReader(address)'])
const seen: { method: string; url: string; body: string; ts: string; nonce: string; sig: string }[] = []
let srv: ReturnType<typeof Bun.serve>, url: string, access: Address

beforeAll(async () => {
  const hosts = new Map<string, node.ChainHost>()
  const chain = (id: string): node.ChainHandleLike => {
    let h = hosts.get(id)
    if (!h) hosts.set(id, (h = new node.ChainHost(bunSql(), wasm, { rootAdmin: admin.address, chain })))
    return h
  }
  srv = Bun.serve({
    port: 0,
    fetch: async (r) => {
      const h = (k: string) => r.headers.get(k) ?? ''
      if (h('x-sig')) seen.push({ method: r.method, url: r.url, body: await r.clone().text(), ts: h('x-ts'), nonce: h('x-nonce'), sig: h('x-sig') })
      return node.handle(r, { chain })
    },
  })
  url = `http://localhost:${srv.port}`
  await new node.NodeClient(url, admin).createChain(await node.prepareChain(admin))
  access = (await new node.NodeClient(url).health()).root!.access
})
afterAll(() => srv.stop(true))

test('nonce, submit and call against the worker', async () => {
  const c = chainClient(url, admin)
  const n = await c.nonce('root')
  expect(n).toBe(3)
  const data = encodeFunctionData({ abi: ACCESS, functionName: 'addReader', args: [privateKeyToAccount(generatePrivateKey()).address] })
  const tx = await admin.signTransaction({ type: 'eip1559', chainId: 31337, nonce: n, to: access, data, gas: 300_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })
  const r = await c.submit('root', [tx])
  expect(r.results).toEqual([expect.objectContaining({ result: 'mined' })])
  expect(await c.nonce('root')).toBe(4)
  const out = await c.call('root', access, encodeFunctionData({ abi: ACCESS, functionName: 'admin' }))
  expect(decodeFunctionResult({ abi: ACCESS, functionName: 'admin', data: out })).toBe(admin.address)
})

test("every signed request recovers to the account with node's recoverSigner", async () => {
  expect(seen.length).toBeGreaterThan(0)
  for (const s of seen) expect(await node.recoverSigner(s.method, new URL(s.url), s.body, s)).toBe(admin.address.toLowerCase())
})

test("a refused request throws NodeError with the worker's status and error", async () => {
  const e = await chainClient(url, admin).call('nochain', access, '0x').catch((x) => x)
  expect(e).toBeInstanceOf(NodeError)
  expect(e).toMatchObject({ status: 404, error: 'no such chain' })
})

test('@evmb/node re-exports what moved, unchanged', () => {
  for (const k of ['signRequest', 'canonicalTarget', 'sha256Hex', 'NodeError', 'abiHash', 'AUTH_VERSION'] as const)
    expect((node as Record<string, unknown>)[k]).toBe((signer as Record<string, unknown>)[k])
})
