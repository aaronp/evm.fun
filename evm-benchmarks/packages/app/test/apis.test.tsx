import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { parseAbi, type AbiFunction } from 'viem'
import { defaultMapping, encodeArgs, mappingText, matchRoute, parseMapping, type ApiView, type ContractView } from '@evmb/workspace'
import { ApiDetail, TryResult } from '../src/apis/ApiPage'
import { ApisCard } from '../src/apis/ApisCard'
import { apiName, apisFor, isApi, ownRoutes, requestPath, routeUrl, routesOr } from '../src/apis/view'
import { kindOf, kinds } from '../src/apps/kinds'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const ADMIN = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const BOB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const CAROL = '0xcccccccccccccccccccccccccccccccccccccccc'
const KV = '0x9999000000000000000000000000000000005678'
const SHA = 'ab'.repeat(32)
const abi = parseAbi(['function get(string key) view returns (string)', 'function keys() view returns (string[])', 'function set(string key, string value)'])
const fns = abi.filter((x): x is AbiFunction => x.stateMutability === 'view')
const routes = JSON.stringify({ version: 1, functions: fns, routes: [{ path: 'values/:key', fn: 'get' }, { path: 'keys', fn: 'keys' }] })
const view: ApiView = { target: KV, routes, admin: ADMIN, editors: [BOB], callers: [CAROL] }
const contract = (name: string, recipe: string): ContractView => ({ name, address: `0x${name.length.toString().padStart(40, '0')}`, recipe, params: '', access: ADMIN, meta: {} })
const kv = { ...contract('kv', `market:https://m.test/index.json#kv@v0.1;contract=KeyValueStore;sha256=${SHA}`), address: KV } as ContractView
const api = (name: string) => contract(name, `builtin:http-api;sha256=${SHA}`)
const detail = (me: string, o: Partial<Parameters<typeof ApiDetail>[0]> = {}) => html(
  <ApiDetail name="kv-public" chainId="abc" origin="https://w.test" me={me} view={view} onTry={async () => ({ status: 200, body: {} })} onSaveRoutes={async () => {}} onRole={async () => {}} {...o} />,
)
const section = (h: string, name: string) => new RegExp(`<section aria-label="${name}"[\\s\\S]*?</section>`).exec(h)?.[0] ?? ''

describe('HTTP APIs', () => {
  test('apiName, routeUrl, requestPath', () => {
    expect(apiName('kv', [])).toBe('kv-api')
    expect(apiName('kv', ['kv-api'])).toBe('kv-api-2')
    expect(routeUrl('https://w.test/', 'abc', 'kv-public', 'values/colour?x=1')).toBe('https://w.test/chains/abc/api/kv-public/values/colour?x=1')
    const get2 = parseAbi(['function get(string key, uint256 n) view returns (string)'])[0]!
    expect(requestPath('values/:key', get2.inputs, ['hello world', '123456789012345678901234567890'])).toBe('values/hello%20world?n=123456789012345678901234567890')
    expect(requestPath('keys', [], [])).toBe('keys')
  })

  test('unnamed inputs (a public mapping getter) round-trip from the app URL to the server match', () => {
    const abi = parseAbi(['function balances(address) view returns (uint256)', 'function pair(uint256, uint256) view returns (uint256)'])
    const m = parseMapping(mappingText(defaultMapping(abi)))
    const who = '0x0000000000000000000000000000000000000001'
    for (const [path, vals] of [['balances', [who]], ['pair', ['2', '3']]] as const) {
      const [p, q = ''] = requestPath(path, (m.functions.find((f) => f.name === path)!).inputs, [...vals]).split('?')
      const hit = matchRoute(m, p!)!
      expect(encodeArgs(hit.fn, hit.params, new URLSearchParams(q))).toEqual(path === 'pair' ? [2n, 3n] : [who])
    }
  })

  test('an HTTP API contract is type API from its recipe', () => {
    expect(isApi(api('kv-public'))).toBe(true)
    expect(isApi(kv)).toBe(false)
    expect(kindOf(api('kv-public'))?.type).toBe('API')
  })

  test('apisFor matches HTTP APIs by their params\' target, ignoring case; unparsable params don\'t match', () => {
    const on = (name: string, params: string) => ({ ...api(name), params })
    const got = apisFor(KV, [
      { ...kv, params: JSON.stringify([KV]) }, on('kv-public', JSON.stringify([KV.toUpperCase().replace('0X', '0x')])), on('other', JSON.stringify([BOB])),
      on('broken', '{'), on('empty', ''), { ...contract('token', `builtin:token;sha256=${SHA}`), params: JSON.stringify([KV]) },
    ])
    expect(got.map((c) => c.name)).toEqual(['kv-public'])
  })

  test('routesOr: given routes as they are; blank → the default mapping of the target\'s ABI', async () => {
    expect(await routesOr(routes, async () => { throw new Error('not read') })).toBe(routes)
    expect(await routesOr('  ', async () => ({ abi }))).toBe(mappingText(defaultMapping(abi)))
    expect(routesOr('', async () => ({ missing: true }))).rejects.toThrow('write its routes')
  })

  test('ownRoutes: Add API starts from the market entry\'s routes file or the draft\'s routes; otherwise none (the default)', async () => {
    const dir = new URL('../../../examples/market/', import.meta.url)
    const file = (n: string) => readFileSync(new URL(n, dir), 'utf8')
    const IDX = 'https://m.test/index.json'
    const site: Record<string, string> = { [IDX]: file('index.json'), 'https://m.test/KeyValueStore.routes.json': file('KeyValueStore.routes.json') }
    const f = (async (u: string) => u in site ? new Response(site[u]) : new Response('', { status: 404 })) as unknown as typeof fetch
    expect(await ownRoutes(kv, { drafts: [], marketUrl: IDX, f })).toBe(file('KeyValueStore.routes.json'))
    // another marketplace than the current one, or an entry without a routes file
    expect(await ownRoutes(kv, { drafts: [], marketUrl: 'https://other/index.json', f })).toBeUndefined()
    const bare = JSON.stringify({ contracts: [{ id: 'kv', name: 'KV', source: 'KeyValueStore.sol' }] })
    expect(await ownRoutes(kv, { drafts: [], marketUrl: IDX, f: (async () => new Response(bare)) as unknown as typeof fetch })).toBeUndefined()
    const d = contract('mine', `draft:d1;contract=KV;sha256=${SHA}`)
    const draft = { id: 'd1', name: 'Mine', source: '', updatedAt: 0 }
    expect(await ownRoutes(d, { drafts: [{ ...draft, routes }], marketUrl: IDX, f })).toBe(routes)
    expect(await ownRoutes(d, { drafts: [draft], marketUrl: IDX, f })).toBeUndefined()
    expect(await ownRoutes(api('kv-public'), { drafts: [], marketUrl: IDX, f })).toBeUndefined()
  })

  test('the API page lists each route with Try it and Copy, its full URL', () => {
    const h = section(detail(CAROL), 'Routes')
    expect(h).toContain('GET …/api/kv-public/values/:key')
    expect(h).toContain('GET …/api/kv-public/keys')
    expect(h.match(/>Try it</g)?.length).toBe(2)
    expect(h.match(/>Copy</g)?.length).toBe(2)
    expect(h).toContain('https://w.test/chains/abc/api/kv-public/keys')
    // get's key input
    expect(h).toMatch(/key <span[^>]*>string</)
  })

  test('a local chain: each URL says it works after you deploy; Try it stays', () => {
    const h = detail(ADMIN, { local: true })
    expect(h).toContain('Works after you deploy.')
    expect(h).toContain('>Try it<')
    expect(detail(ADMIN)).not.toContain('Works after you deploy.')
  })

  test('a Try it result is text in a <pre>, never HTML: status and the JSON body', () => {
    const h = html(<TryResult status={200} body={{ result: '<img src=x onerror=alert(1)>' }} />)
    expect(h).toContain('<pre')
    expect(h).toContain('200')
    expect(h).toContain('&quot;result&quot;: &quot;&lt;img src=x onerror=alert(1)&gt;&quot;')
    expect(h).not.toContain('<img')
  })

  test('Edit routes only for editors; Add on Who can edit / Who can call only for the admin', () => {
    const admin = detail(ADMIN), editor = detail(BOB), caller = detail(CAROL)
    expect(admin).toContain('>Edit routes<')
    expect(editor).toContain('>Edit routes<')
    expect(caller).not.toContain('>Edit routes<')
    for (const h of [admin, editor, caller]) {
      expect(section(h, 'Who can edit')).toContain('>Who can edit<')
      expect(section(h, 'Who can call')).toContain('>Who can call<')
    }
    expect(section(admin, 'Who can edit')).toContain('>Add<')
    expect(section(admin, 'Who can call')).toContain('>Add<')
    expect(section(admin, 'Who can call')).toContain('0xcccc…cccc')
    expect(section(admin, 'Who can edit')).toContain('0xbbbb…bbbb')
    expect(editor).not.toContain('>Add<')
    expect(editor).not.toContain('>Remove<')
  })

  test('routes that don\'t parse show why; a failed read shows its error', () => {
    expect(detail(ADMIN, { view: { ...view, routes: '{' } })).toContain('role="alert"')
    expect(detail(ADMIN, { view: undefined, error: 'not a reader' })).toContain('not a reader')
  })

  test('the APIs card: No APIs yet and Add API for the chain admin; each API listed', () => {
    const card = (o: Partial<Parameters<typeof ApisCard>[0]> = {}) => html(<ApisCard apis={[]} canAdd name="kv-api" routes="" onOpen={noop} onAdd={async () => {}} {...o} />)
    expect(card()).toContain('>APIs<')
    expect(card()).toContain('No APIs yet')
    expect(card()).toContain('>Add API<')
    // not an admin: Add API disabled with why; still reading: none
    expect(card({ canAdd: false, denied: 'Only members of admins can add here.' })).toMatch(/<button[^>]*title="Only members of admins can add here."[^>]*disabled=""[^>]*>Add API<|<button[^>]*disabled=""[^>]*title="Only members of admins can add here."[^>]*>Add API</)
    expect(card({ canAdd: undefined })).not.toContain('>Add API<')
    expect(card({ apis: [api('kv-public')] })).toContain('>kv-public<')
    expect(card({ apis: [api('kv-public')] })).not.toContain('No APIs yet')
    // plan 42: by its label
    expect(card({ apis: [{ ...api('kv-public'), meta: { label: 'Public KV' } }] })).toContain('>Public KV<')
  })

  test('the HTTP API kind: its target a required pick of the chain\'s contracts, never an API; routes multi-line', () => {
    const [target, routes] = kinds().find((k) => k.id === 'http-api')!.params!({ chain: { id: 'abc', name: 'Household', desc: '', createdAt: 0, status: 'local' }, installed: [kv, api('kv-public')] })
    expect(target).toMatchObject({ name: 'target_', value: '' })
    expect([kv, api('kv-public')].filter(target!.pick!).map((c) => c.name)).toEqual(['kv'])
    expect(routes).toMatchObject({ name: 'routes_', value: '', rows: 6 })
  })
})
