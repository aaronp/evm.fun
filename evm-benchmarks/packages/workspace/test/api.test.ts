import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { hexToBytes, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { HttpApi } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace, defaultMapping, mappingText, sha256Hex, type Mapping } from '../src'
import { startWorker, wasm, noWallets, sessionOf } from './harness'
import KeyValueStore from '../../node/test/fixtures/KeyValueStore.json'

const acct = (n: string) => { const key = keccak256(toBytes(n)); return { key, a: privateKeyToAccount(key) } }
const A = acct('api-a'), B = acct('api-b'), C = acct('api-c')
let w: Awaited<ReturnType<typeof startWorker>>
let prompts = 0
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => (prompts++, 'pw') }) })
const storage = new MemoryWorkspaceStorage()
const open = async (me: Address) => Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, me), storage, wasm, followerStore: new MemoryFollowerStore(), ...noWallets })
const kvAbi = KeyValueStore.abi as Abi
const kvMap = (extra: Mapping['routes'] = []): string =>
  mappingText({ ...defaultMapping(kvAbi), routes: [{ path: 'values/:key', fn: 'get' }, { path: 'keys', fn: 'keys' }, ...extra] })

let id: string, kv: Address
beforeAll(async () => {
  w = await startWorker()
  for (const k of [A.key, B.key, C.key]) await keys.importKey(k)
  const a = await open(A.a.address)
  id = (await a.createChain('apis', '')).id
  kv = (await a.install(id, { name: 'kv', abi: kvAbi, bytecode: KeyValueStore.bytecode as `0x${string}`, args: [], recipe: '' })).address
})
afterAll(() => w.stop())

describe('APIs on a local chain', () => {
  test('addApi installs the built-in HTTP API; callApi serves the second value', async () => {
    const a = await open(A.a.address)
    const v = await a.addApi(id, { name: 'kv-public', target: kv, routes: kvMap() })
    expect(v.recipe).toBe(`builtin:http-api;sha256=${await sha256Hex(hexToBytes(HttpApi.bytecode))}`)
    expect(v.params).toBe(JSON.stringify([kv]))
    await a.write(id, kv, kvAbi, 'set', ['colour', 'blue'])
    await a.write(id, kv, kvAbi, 'set', ['colour', 'blue2'])
    expect(await a.callApi(id, 'kv-public', 'values/colour')).toEqual({ status: 200, body: { result: 'blue2' } })
    expect(await a.callApi(id, 'kv', 'keys')).toEqual({ status: 404, body: { error: "kv isn't an API" } })
    expect(await a.callApi(id, 'none', 'keys')).toEqual({ status: 404, body: { error: 'no such API' } })
  })

  test('a bad mapping is refused before installing', async () => {
    keys.lock()
    prompts = 0
    await expect((await open(A.a.address)).addApi(id, { name: 'bad', target: kv, routes: '{' })).rejects.toThrow('not JSON')
    expect(prompts).toBe(0)
  })

  test('setApiRole adds a caller: bob gets 200, carol 403', async () => {
    const a = await open(A.a.address)
    await a.setApiRole(id, 'kv-public', B.a.address, 'caller', true)
    const v = await a.api(id, 'kv-public')
    expect(v).toEqual({ target: kv, routes: kvMap(), admin: A.a.address, editors: [], callers: [B.a.address] })
    expect(await (await open(B.a.address)).callApi(id, 'kv-public', 'values/colour')).toEqual({ status: 200, body: { result: 'blue2' } })
    expect(await (await open(C.a.address)).callApi(id, 'kv-public', 'values/colour')).toEqual({ status: 403, body: { error: 'not a caller of kv-public' } })
  })

  test('RF5: routes over 8 KiB or with a :param its fn lacks are refused before signing; nothing sent', async () => {
    const a = await open(A.a.address)
    const before = (await a.chains()).find((c) => c.id === id)!.dump
    keys.lock()
    prompts = 0
    await expect(a.setApiRoutes(id, 'kv-public', ' '.repeat(8193))).rejects.toThrow('routes are over 8 KiB')
    await expect(a.setApiRoutes(id, 'kv-public', kvMap([{ path: 'v/:name', fn: 'get' }]))).rejects.toThrow('v/:name: get has no input name')
    expect(prompts).toBe(0)
    expect((await open(A.a.address)).chains().find((c) => c.id === id)!.dump).toEqual(before)
  })

  test('a non-editor’s setApiRoutes is `editors only`, a non-admin’s setApiRole `admin only`, before any prompt', async () => {
    const b = await open(B.a.address)
    keys.lock()
    prompts = 0
    await expect(b.setApiRoutes(id, 'kv-public', kvMap())).rejects.toThrow('editors only')
    await expect(b.setApiRole(id, 'kv-public', C.a.address, 'caller', true)).rejects.toThrow('admin only')
    expect(prompts).toBe(0)
  })

  test('setApiRoutes lands: an editor’s new route serves', async () => {
    const a = await open(A.a.address)
    await a.setApiRole(id, 'kv-public', B.a.address, 'editor', true)
    await (await open(B.a.address)).setApiRoutes(id, 'kv-public', kvMap([{ path: 'v/:key', fn: 'get' }]))
    expect((await a.api(id, 'kv-public')).editors).toEqual([B.a.address])
    expect(await a.callApi(id, 'kv-public', 'v/colour', '')).toEqual({ status: 200, body: { result: 'blue2' } })
    await a.setApiRole(id, 'kv-public', B.a.address, 'editor', false)
  })
})

describe('APIs on a cloud chain', () => {
  beforeAll(async () => {
    const a = await open(A.a.address)
    await a.deploy(id, { code: await w.issue() })
  })

  test('callApi goes through the worker: bob (not a chain reader) gets the same 200', async () => {
    // a cloud read: B and C sign in first (reads never unlock)
    for (const k of [B, C]) await (await keys.resolve(k.a.address, 'Sign in')).withSigner(async () => {})
    const b = await open(B.a.address)
    expect(await b.callApi(id, 'kv-public', 'values/colour')).toEqual({ status: 200, body: { result: 'blue2' } })
    expect(await b.callApi(id, 'kv-public', 'values', 'key=colour')).toEqual({ status: 404, body: { error: 'no such route' } })
    expect(await (await open(C.a.address)).callApi(id, 'kv-public', 'values/colour')).toEqual({ status: 403, body: { error: 'not a caller of kv-public' } })
  })

  test('setApiRoutes on cloud lands and callApi reflects it', async () => {
    const a = await open(A.a.address)
    await a.setApiRoutes(id, 'kv-public', kvMap([{ path: 'values', fn: 'get' }]))
    expect((await a.api(id, 'kv-public')).routes).toBe(kvMap([{ path: 'values', fn: 'get' }]))
    expect(await (await open(B.a.address)).callApi(id, 'kv-public', 'values', '?key=colour')).toEqual({ status: 200, body: { result: 'blue2' } })
  })
})
