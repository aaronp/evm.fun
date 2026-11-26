import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, toBytes, type Abi, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { Aliases, HttpApi } from '@evmb/contracts'
import { ChainHost, handle, type ChainHandleLike } from '../src/router'
import { NodeClient, NodeError, accessTx, mined, setupTxs } from '../src/client'
import { defaultMapping, mappingText, type Mapping } from '../src/api'
import { bunSql } from './bunSql'
import { wasm } from './workload'
import { createNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import KeyValueStore from './fixtures/KeyValueStore.json'
import Probe from './fixtures/Probe.json'

const acct = (n: string) => privateKeyToAccount(keccak256(toBytes(n)))
const admin = acct('api-admin'), caller = acct('api-caller'), reader = acct('api-reader')
const hosts = new Map<string, ChainHost>()
const chainHost = (id: string): ChainHandleLike => {
  let h = hosts.get(id)
  if (!h) hosts.set(id, (h = new ChainHost(bunSql(), wasm, { rootAdmin: admin.address, chain: chainHost })))
  return h
}
let srv: ReturnType<typeof Bun.serve>, url: string
const as = (a: typeof admin) => new NodeClient(url, a)
/** GET /chains/root/api/<rest> as `who` (unsigned if none) → { status, body } */
const get = (who: typeof admin | undefined, rest: string) =>
  new NodeClient(url, who)['req']<unknown>('GET', `/chains/root/api/${rest}`, undefined, !!who)
    .then((body) => ({ status: 200, body }), (e) => ({ status: (e as NodeError).status, body: { error: (e as NodeError).error } }))

const tx = { type: 'eip1559', maxFeePerGas: 0n, maxPriorityFeePerGas: 0n, chainId: 31337, gas: 10_000_000n } as const
let nonce = 2 // after the two set-up txs
const send = async (to: Address | undefined, data: Hex) => mined(await as(admin).submit('root', [await admin.signTransaction({ ...tx, nonce: nonce++, to, data })]))
const deploy = async (c: { abi: Abi; bytecode: Hex }, args?: unknown[]) => {
  const at = getContractAddress({ from: admin.address, nonce: BigInt(nonce) })
  await send(undefined, encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args } as never))
  return at
}
const call = (to: Address, abi: Abi, functionName: string, args: unknown[]) => send(to, encodeFunctionData({ abi, functionName, args } as never))

beforeAll(async () => {
  srv = Bun.serve({ port: 0, fetch: (r) => handle(r, { chain: chainHost }) })
  url = `http://localhost:${srv.port}`
  const node = await createNode({ chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, engine: await createRevmEngine({ wasm }) })
  const dump = await node.dumpState()
  await node.dispose()
  await as(admin).createChain({ dump, setup: await setupTxs(admin, 0, 31337) })
  const { access, aliases } = await as(admin).info('root')

  const kvAbi = KeyValueStore.abi as Abi
  const kv = await deploy(KeyValueStore as never)
  const kvMap: Mapping = { ...defaultMapping(kvAbi), routes: [{ path: 'values/:key', fn: 'get' }, { path: 'values', fn: 'get' }, { path: 'keys', fn: 'keys' }] }
  const kvApi = await deploy(HttpApi, [kv, mappingText(kvMap)])
  const probe = await deploy(Probe as never)
  const pm = defaultMapping(Probe.abi as Abi)
  const probeApi = await deploy(HttpApi, [probe, mappingText({ ...pm, routes: [...pm.routes, { path: 'fail/:key', fn: 'fail' }] })])
  // whoami declared as returning a string, so its result can't be decoded
  const whoami = pm.functions.find((f) => f.name === 'whoami')!
  const garbledApi = await deploy(HttpApi, [probe, mappingText({ version: 1, functions: [{ ...whoami, outputs: [{ name: '', type: 'string' }] }], routes: [{ path: 'whoami', fn: 'whoami' }] })])
  for (const [name, at] of [['kv', kv], ['kv-public', kvApi], ['probe', probeApi], ['garbled', garbledApi]] as const)
    await call(aliases, Aliases.abi, 'register', [name, at, '', '', access])
  await call(kv, kvAbi, 'set', ['colour', 'blue'])
  await call(kv, kvAbi, 'set', ['colour', 'blue2'])
  await call(kv, kvAbi, 'set', ['café', 'au lait'])
  await call(kvApi, HttpApi.abi, 'setCaller', [caller.address, true])
  for (const a of [probeApi, garbledApi]) await call(a, HttpApi.abi, 'setCaller', [caller.address, true])
  mined(await as(admin).submit('root', [await accessTx(admin, nonce++, access, 'addReader', reader.address)]))
})
afterAll(() => srv.stop(true))

describe('GET /chains/<chain>/api/<api>/<path…>', () => {
  test('a caller who is not a chain reader reads the target (RF2)', async () => {
    expect(await get(caller, 'kv-public/values/colour')).toEqual({ status: 200, body: { result: 'blue2' } })
    expect(await get(caller, 'kv-public/keys')).toEqual({ status: 200, body: { result: ['colour', 'café'] } })
    expect(await get(caller, 'kv-public/values/caf%C3%A9')).toEqual({ status: 200, body: { result: 'au lait' } })
    expect(await as(caller).info('root').catch((e) => (e as NodeError).status)).toBe(403)
    expect(await get(caller, 'kv-public/values?key=colour')).toEqual({ status: 200, body: { result: 'blue2' } })
  })

  test('a chain reader who is not a caller is refused (RF2)', async () => {
    expect(await get(reader, 'kv-public/values/colour')).toEqual({ status: 403, body: { error: 'not a caller of kv-public' } })
  })

  test("an ordinary contract isn't an API (RF3); an unknown name is no such API", async () => {
    expect(await get(caller, 'kv/values/colour')).toEqual({ status: 404, body: { error: "kv isn't an API" } })
    expect(await get(caller, 'nope/x')).toEqual({ status: 404, body: { error: 'no such API' } })
    expect(await get(caller, 'kv-public/nope')).toEqual({ status: 404, body: { error: 'no such route' } })
  })

  test('values without its key is 400', async () => {
    expect(await get(caller, 'kv-public/values')).toEqual({ status: 400, body: { error: 'bad key: missing' } })
  })

  test('a revert is 422 with its reason (Error(string)); an undecodable custom error says so', async () => {
    expect(await get(caller, 'probe/fail/colour')).toEqual({ status: 422, body: { error: 'no such key' } })
    expect(await get(caller, 'probe/failCustom?key=x')).toEqual({ status: 422, body: { error: 'execution reverted' } })
  })

  test("the read runs as the caller: msg.sender is the signer", async () => {
    expect(await get(caller, 'probe/whoami')).toEqual({ status: 200, body: { result: caller.address } })
  })

  test('an undecodable target result is a short 500', async () => {
    const r = await get(caller, 'garbled/whoami')
    expect(r.status).toBe(500)
    expect((r.body as { error: string }).error).toMatch(/^can't read garbled: [^\n]+$/)
  })

  test('unsigned is 401', async () => {
    expect((await get(undefined, 'kv-public/values/colour')).status).toBe(401)
  })
})
