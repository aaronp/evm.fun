import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import solc from 'solc'
import { createNode } from 'webevm'
import { createPublicClient, createWalletClient, custom, decodeEventLog, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { compileFile } from '../src/compile'
// @evmb/node isn't a dependency of this package; its source is plain TS
import { parseMapping } from '../../node/src/api'

const market = join(import.meta.dir, '../../../examples/market')
const a = privateKeyToAccount(`0x${'11'.repeat(32)}`)
const b = privateKeyToAccount(`0x${'22'.repeat(32)}`)

async function withKv(fn: (c: { abi: any; addr: Hex; as: (acc: typeof a) => any; pub: any }) => Promise<void>) {
  const entry = JSON.parse(readFileSync(join(market, 'index.json'), 'utf8')).contracts.find((c: any) => c.id === 'kv')
  const r = await compileFile(solc, entry.source, readFileSync(join(market, entry.source), 'utf8'), async () => null)
  expect(r.errors.filter(e => e.severity === 'error')).toEqual([])
  const { abi, bytecode } = r.contracts.find(c => c.name === entry.contract)! as any
  const node = await createNode({
    chainId: 31337, miningConfig: { type: 'auto' },
    initialBalances: { [a.address]: 10n ** 21n, [b.address]: 10n ** 21n },
  })
  try {
    const transport = custom({ request: ({ method, params }: any) => node.request({ method, params }) as any })
    const pub = createPublicClient({ transport })
    const as = (acc: typeof a) => createWalletClient({ account: acc, transport })
    const addr = (await pub.waitForTransactionReceipt({
      hash: await as(a).deployContract({ abi, bytecode, chain: null } as any),
    })).contractAddress!
    await fn({ abi, addr, as, pub })
  } finally {
    await node.dispose()
  }
}

describe('KeyValueStore', () => {
  test('set/get/keys/remove, Set log, writer rules', () => withKv(async ({ abi, addr, as, pub }) => {
    const call = (acc: typeof a, functionName: string, args: unknown[]) =>
      as(acc).writeContract({ address: addr, abi, functionName, args, chain: null, gas: 500_000n } as any)
    const read = (functionName: string, args: unknown[] = []) =>
      pub.readContract({ address: addr, abi, functionName, args })

    const h = await call(a, 'set', ['k', 'v1'])
    const rc = await pub.waitForTransactionReceipt({ hash: h })
    expect(decodeEventLog({ abi, ...rc.logs[0]! }).args).toEqual({ key: 'k', value: 'v1', by: a.address })
    expect(await read('get', ['k'])).toBe('v1')
    await pub.waitForTransactionReceipt({ hash: await call(a, 'set', ['k', 'v2']) })
    expect(await read('get', ['k'])).toBe('v2')
    expect(await read('keys')).toEqual(['k'])
    await pub.waitForTransactionReceipt({ hash: await call(a, 'remove', ['k']) })
    expect(await read('keys')).toEqual([])
    expect(await read('writers')).toEqual([a.address])

    await expect(pub.simulateContract({ address: addr, abi, functionName: 'set', args: ['x', 'y'], account: b })).rejects.toThrow('not a writer')
    await expect(pub.simulateContract({ address: addr, abi, functionName: 'remove', args: ['nope'], account: a })).rejects.toThrow('no such key')
    await expect(pub.simulateContract({ address: addr, abi, functionName: 'removeWriter', args: [a.address], account: a })).rejects.toThrow('last writer')
  }), 60_000)

  test('KeyValueStore.routes.json parses and lists get, keys, writers exactly as compiled', async () => {
    const entry = JSON.parse(readFileSync(join(market, 'index.json'), 'utf8')).contracts.find((c: any) => c.id === 'kv')
    const r = await compileFile(solc, entry.source, readFileSync(join(market, entry.source), 'utf8'), async () => null)
    const abi = r.contracts.find(c => c.name === entry.contract)!.abi as any[]
    const m = parseMapping(readFileSync(join(market, entry.routes), 'utf8'))
    expect(m.routes).toEqual([{ path: 'values/:key', fn: 'get' }, { path: 'keys', fn: 'keys' }, { path: 'writers', fn: 'writers' }])
    expect(m.functions).toEqual(['get', 'keys', 'writers'].map((n) => abi.find((x) => x.name === n)))
  })
})

describe('OpenKeyValueStore', () => {
  test('the open-kv entry compiles, has no writer list, and its routes match the compiled ABI', async () => {
    const entry = JSON.parse(readFileSync(join(market, 'index.json'), 'utf8')).contracts.find((c: any) => c.id === 'open-kv')
    expect(entry).toEqual({
      id: 'open-kv', name: 'Open key–value store', type: 'Storage', version: 'v0.1', contract: 'OpenKeyValueStore',
      source: 'OpenKeyValueStore.sol', routes: 'OpenKeyValueStore.routes.json', desc: 'String keys and values; who may write is left to the chain.',
    })
    const r = await compileFile(solc, entry.source, readFileSync(join(market, entry.source), 'utf8'), async () => null)
    expect(r.errors.filter(e => e.severity === 'error')).toEqual([])
    const abi = r.contracts.find(c => c.name === entry.contract)!.abi as any[]
    expect(abi.filter((x) => x.type === 'function').map((x) => x.name).sort()).toEqual(['get', 'keys', 'remove', 'set'])
    const m = parseMapping(readFileSync(join(market, entry.routes), 'utf8'))
    expect(m.routes).toEqual([{ path: 'values/:key', fn: 'get' }, { path: 'keys', fn: 'keys' }])
    expect(m.functions).toEqual(['get', 'keys'].map((n) => abi.find((x) => x.name === n)))
  })
})
