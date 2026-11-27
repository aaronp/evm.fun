import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { ChainRecord, ContractView } from '@evmb/workspace'
import { formatRecipe, sha256Hex } from '@evmb/workspace'
import { MintableToken } from '@evmb/contracts'
import { hexToBytes } from 'viem'
import { builtins, defaultName, installable, items, onChain } from '../src/studio/catalogue'
import { loadIndex, loadRoutes, loadSource, parseIndex } from '../src/studio/market'
import { resolveAbi } from '../src/studio/resolve'

const root = new URL('../../../examples/market/', import.meta.url)
const indexText = readFileSync(new URL('index.json', root), 'utf8')
const kvSource = readFileSync(new URL('KeyValueStore.sol', root), 'utf8')
const URL_ = 'https://m.test/market/index.json'
const abi = [{ type: 'function', name: 'get', inputs: [], outputs: [], stateMutability: 'view' }]
const compile = async () => ({ contracts: [{ file: 'a.sol', name: 'KeyValueStore', abi, bytecode: '0x00' as const }], errors: [] })
const fetcher = (files: Record<string, string>): typeof fetch => (async (u: string) =>
  u in files ? new Response(files[u]) : new Response('nope', { status: 404 })) as unknown as typeof fetch
const site = { [URL_]: indexText, 'https://m.test/market/KeyValueStore.sol': kvSource }
const view = (recipe: string, name = 'kv'): ContractView => ({ name, address: '0x0000000000000000000000000000000000000001', recipe, params: '', access: '0x0000000000000000000000000000000000000002' })
const market = (sha256: string, index = URL_) => formatRecipe({ kind: 'market', index, id: 'kv', version: 'v0.1', contract: 'KeyValueStore', sha256 })

describe('market', () => {
  test('parseIndex accepts the example and rejects bad shapes', () => {
    const es = parseIndex(JSON.parse(indexText))
    expect(es[0]).toMatchObject({ id: 'kv', source: 'KeyValueStore.sol', contract: 'KeyValueStore', roles: ['Writer'] })
    expect(() => parseIndex({})).toThrow('bad marketplace index')
    expect(() => parseIndex([])).toThrow('bad marketplace index')
    expect(() => parseIndex({ contracts: {} })).toThrow('bad marketplace index')
    expect(() => parseIndex({ contracts: [{ id: 'x', name: 'X' }] })).toThrow('bad marketplace index')
    // the recipe's separators can't appear in an id or version
    for (const bad of [{ id: 'a#b' }, { id: 'a;b' }, { id: 'a@b' }, { version: '1#2' }, { version: '1;2' }, { version: '1@2' }])
      expect(() => parseIndex({ contracts: [{ id: 'x', name: 'X', source: 'x.sol', ...bad }] })).toThrow('bad marketplace index')
    expect(parseIndex({ contracts: [{ id: 'x', name: 'X', source: 'x.sol' }] })[0]!.version).toBe('')
  })
  test('loadIndex rejects on 404 and non-JSON; loadSource resolves against the index url', async () => {
    expect((await loadIndex(URL_, fetcher(site))).map((e) => e.id)).toEqual(['kv', 'open-kv'])
    await expect(loadIndex(URL_, fetcher({}))).rejects.toThrow()
    await expect(loadIndex(URL_, fetcher({ [URL_]: '<html>' }))).rejects.toThrow('bad marketplace index')
    const [e] = parseIndex(JSON.parse(indexText))
    expect(await loadSource(URL_, e!, fetcher(site))).toBe(kvSource)
  })
  test('parseIndex keeps an entry\'s routes file; loadRoutes resolves it against the index url', async () => {
    const [e] = parseIndex(JSON.parse(indexText))
    expect(e!.routes).toBe('KeyValueStore.routes.json')
    expect(parseIndex({ contracts: [{ id: 'x', name: 'X', source: 'x.sol', routes: 3 }] })[0]).not.toHaveProperty('routes')
    const routes = readFileSync(new URL('KeyValueStore.routes.json', root), 'utf8')
    expect(await loadRoutes(URL_, e!, fetcher({ 'https://m.test/market/KeyValueStore.routes.json': routes }))).toBe(routes)
  })
})

describe('catalogue', () => {
  const es = parseIndex({ contracts: [...JSON.parse(indexText).contracts, { id: 'z', name: 'Z', type: 'Weird', source: 'z.sol' }] })
  test('items: built-ins first, market as Community, unknown type is Custom', () => {
    const all = items(es, URL_)
    expect(all.slice(0, builtins.length)).toEqual(builtins)
    expect(builtins[0]!.note).toBe('Owner starts as you; hand it over with transferOwnership.')
    expect(all.slice(builtins.length).map((i) => [i.id, i.type, i.publisher])).toEqual([['kv', 'Storage', 'Community'], ['open-kv', 'Storage', 'Community'], ['z', 'Custom', 'Community']])
  })
  test('onChain', () => {
    const [token, onboarding] = builtins as [typeof builtins[0], typeof builtins[0]]
    const kv = items(es, URL_)[builtins.length]!
    expect(onChain(token, [view(formatRecipe({ kind: 'builtin', id: 'token', sha256: 'ab' }))])).toBe(true)
    expect(onChain(token, [])).toBe(false)
    expect(onChain(onboarding, [view('', 'onboarding')])).toBe(true)
    expect(onChain(kv, [view(market('ab'))], URL_)).toBe(true)
    expect(onChain(kv, [view(market('ab', 'https://other/index.json'))], URL_)).toBe(false)
  })
  test('defaultName', () => {
    expect(defaultName('kv', [])).toBe('kv')
    expect(defaultName('kv', ['kv'])).toBe('kv-2')
    expect(defaultName('kv', ['kv', 'kv-2'])).toBe('kv-3')
    expect(defaultName('Key Value!', [])).toBe('key-value')
  })
  test('installable', () => {
    const chain = (id: string): ChainRecord => ({ id, name: 'C', desc: '', createdAt: 0, status: 'local' })
    expect(installable(builtins[1]!, chain('abc'))).toBe('Onboarding can only be installed on Root.')
    expect(installable(builtins[1]!, chain('root'))).toBeUndefined()
    expect(installable(builtins[0]!, chain('abc'))).toBeUndefined()
  })
})

describe('resolveAbi', () => {
  const d = (o: object = {}) => ({ drafts: [], compile, marketUrl: URL_, f: fetcher(site), ...o })
  test('market recipe: abi when the source matches, changed when it differs', async () => {
    const sha = await sha256Hex(kvSource)
    expect(await resolveAbi(view(market(sha)), d())).toEqual({ abi })
    expect(await resolveAbi(view(market(await sha256Hex('other'))), d())).toEqual({ changed: true })
  })
  test('draft: this browser, else found in the marketplace by hash, else missing', async () => {
    const sha = await sha256Hex(kvSource)
    const recipe = formatRecipe({ kind: 'draft', id: 'd1', contract: 'KeyValueStore', sha256: sha })
    expect(await resolveAbi(view(recipe), d())).toEqual({ abi })
    expect(await resolveAbi(view(recipe), d({ f: fetcher({}) }))).toEqual({ missing: true })
    const local = { id: 'd1', name: 'x', source: 'contract A {}', updatedAt: 0 }
    expect(await resolveAbi(view(recipe), d({ drafts: [{ ...local, source: kvSource }], f: fetcher({}) }))).toEqual({ abi })
    expect(await resolveAbi(view(recipe), d({ drafts: [local], f: fetcher({}) }))).toEqual({ changed: true })
  })
  test('a compile that rejects throws, and is not kept: the next open compiles again', async () => {
    const source = 'contract KeyValueStore { /* once failing */ }'
    const recipe = formatRecipe({ kind: 'draft', id: 'd9', contract: 'KeyValueStore', sha256: await sha256Hex(source) })
    const drafts = [{ id: 'd9', name: 'x', source, updatedAt: 0 }]
    await expect(resolveAbi(view(recipe), d({ drafts, compile: async () => { throw new Error('worker failed') } }))).rejects.toThrow('worker failed')
    expect(await resolveAbi(view(recipe), d({ drafts }))).toEqual({ abi })
  })
  test('builtin compares the bytecode hash; empty recipe is none', async () => {
    const sha = await sha256Hex(hexToBytes(MintableToken.bytecode))
    expect(await resolveAbi(view(formatRecipe({ kind: 'builtin', id: 'token', sha256: sha })), d())).toEqual({ abi: MintableToken.abi })
    expect(await resolveAbi(view(formatRecipe({ kind: 'builtin', id: 'token', sha256: 'ab' })), d())).toEqual({ changed: true })
    expect(await resolveAbi(view(''), d())).toEqual({ none: true })
  })
})
