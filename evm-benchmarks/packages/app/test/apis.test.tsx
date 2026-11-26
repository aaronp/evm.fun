import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { parseAbi, type AbiFunction } from 'viem'
import { defaultMapping, mappingText, type ApiView, type ChainRecord, type ContractView } from '@evmb/workspace'
import { ApiDetail, TryResult } from '../src/apis/ApiPage'
import { ApisCard } from '../src/apis/ApisCard'
import { apiName, apisFor, isApi, requestPath, routeUrl, routesOr } from '../src/apis/view'
import { contractCard } from '../src/contracts/view'
import { DeployPage } from '../src/studio/DeployPage'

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
const contract = (name: string, recipe: string): ContractView => ({ name, address: `0x${name.length.toString().padStart(40, '0')}`, recipe, params: '', access: ADMIN })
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

  test('an HTTP API contract is type API from its recipe', () => {
    expect(isApi(api('kv-public'))).toBe(true)
    expect(isApi(kv)).toBe(false)
    expect(contractCard(api('kv-public'), 'Household').type).toBe('API')
  })

  test('apisFor reads only HTTP API contracts and keeps those whose target is this one', async () => {
    const read: string[] = []
    const targets: Record<string, string> = { 'kv-public': KV.toUpperCase().replace('0X', '0x'), other: BOB }
    const got = await apisFor(KV, [kv, api('kv-public'), api('other'), api('broken'), contract('token', `builtin:token;sha256=${SHA}`)], async (n) => {
      read.push(n)
      if (!targets[n]) throw new Error('no such API')
      return { ...view, target: targets[n] as never }
    })
    expect(read.sort()).toEqual(['broken', 'kv-public', 'other'])
    expect(got.map((c) => c.name)).toEqual(['kv-public'])
  })

  test('routesOr: given routes as they are; blank → the default mapping of the target\'s ABI', async () => {
    expect(await routesOr(routes, async () => { throw new Error('not read') })).toBe(routes)
    expect(await routesOr('  ', async () => ({ abi }))).toBe(mappingText(defaultMapping(abi)))
    expect(routesOr('', async () => ({ missing: true }))).rejects.toThrow('write its routes')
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
    expect(card({ canAdd: false })).not.toContain('>Add API<')
    expect(card({ apis: [api('kv-public')] })).toContain('>kv-public<')
    expect(card({ apis: [api('kv-public')] })).not.toContain('No APIs yet')
  })

  test('the Deploy page lists HTTP API with its desc; its target is a picker of the chain\'s contracts', () => {
    const chain: ChainRecord = { id: 'abc', name: 'Household', desc: '', createdAt: 0, status: 'local' }
    const page = (select?: string) => html(<DeployPage chain={chain} installed={[kv, api('kv-public')]} canInstall market={{ url: '', entries: [] }} select={select}
      onMarketUrl={noop} onInstall={async () => {}} onAddApi={async () => {}} drafts={[]} onNewDraft={async () => {}} onOpenDraft={noop} onDeleteDraft={noop} />)
    expect(page()).toContain('>HTTP API</span>')
    expect(page()).toContain('Serves a contract’s data over HTTP routes, to the people you choose.')
    const panel = /aria-label="Selected contract"[\s\S]*?<\/aside>/.exec(page('builtin:http-api'))![0]
    expect(panel).toContain('Choose a contract…')
    expect(panel).toContain('<option value="kv">kv</option>')
    // an API isn't a target; no raw address or routes_ constructor input
    expect(panel).not.toContain('<option value="kv-public">')
    expect(panel).not.toContain('target_')
    expect(panel).toContain('Routes')
  })
})
