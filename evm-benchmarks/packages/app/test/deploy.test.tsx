import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { hexToBytes } from 'viem'
import { MintableToken } from '@evmb/contracts'
import { sha256Hex, type ChainRecord, type ContractView } from '@evmb/workspace'
import { AbiForm, parseArgs } from '../src/studio/AbiForm'
import { DeployPage, build } from '../src/studio/DeployPage'
import { builtins, items } from '../src/studio/catalogue'
import type { MarketEntry } from '../src/studio/market'
import { ContractList } from '../src/contracts/ContractsPage'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const me = '0x1234567890abcdef1234567890abcdef12345678' as const
const URL_ = 'https://m.test/market/index.json'
const root: ChainRecord = { id: 'root', name: 'Root', desc: '', createdAt: 0, status: 'shared' }
const local: ChainRecord = { id: '0e7a1f52-3c1d-4f7e-9a0b-6f2d8c4b1a90', name: 'Household ledger', desc: '', createdAt: 1, status: 'local' }
const kv: MarketEntry = { id: 'kv', name: 'Key–value store', type: 'Storage', version: 'v0.1', roles: ['Writer'], desc: 'Shared keys.', source: 'KeyValueStore.sol', contract: 'KeyValueStore' }
const onboarding: ContractView = { name: 'onboarding', address: '0xAbCdEf0000000000000000000000000000001234', recipe: '', params: '', access: me }
const page = (o: Partial<Parameters<typeof DeployPage>[0]> = {}) => html(
  <DeployPage chain={root} installed={[]} canInstall market={{ url: URL_, entries: [kv] }} onMarketUrl={noop} onInstall={async () => {}} drafts={[]} onNewDraft={async () => {}} onOpenDraft={noop} onDeleteDraft={noop} {...o} />,
)
const card = (h: string, name: string) => new RegExp(`>${name}</span>[\\s\\S]*?</button>`).exec(h)![0]
const deployButton = (h: string, chain: string) => new RegExp(`<button[^>]*>Deploy to ${chain}</button>`).exec(h)![0]

describe('deploy a contract', () => {
  test('header and the two tabs, Marketplace selected', () => {
    const h = page()
    expect(h).toContain('>Deploy a contract</h2>')
    expect(h).toContain('To Root')
    expect(h).toMatch(/role="tab" aria-selected="true"[^>]*>Marketplace</)
    expect(h).toMatch(/role="tab" aria-selected="false"[^>]*>Create your own</)
  })

  test('the Create your own tab opens on request, with its cards', () => {
    const h = page({ tab: 'create' })
    expect(h).toMatch(/role="tab" aria-selected="true"[^>]*>Create your own</)
    expect(h).toContain('>Blank contract<')
    expect(h).not.toContain('aria-label="Selected contract"')
  })

  test('chips are All plus the types present; the Marketplace URL field shows the url', () => {
    const h = page()
    const group = /aria-label="Category"[\s\S]*?<\/div>/.exec(h)![0]
    expect([...group.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['All', 'Token', 'Access', 'API', 'Storage'])
    expect(h).toContain('Marketplace URL')
    expect(h).toContain(`value="${URL_}"`)
    expect(card(h, 'Key–value store')).toContain('Storage · v0.1')
    expect(card(h, 'Key–value store')).toContain('Community')
    expect(card(h, 'Token')).toContain('Built-in')
  })

  test('Onboarding on Root shows On this chain; Token does not', () => {
    const h = page({ installed: [onboarding] })
    expect(card(h, 'Onboarding')).toContain('On this chain')
    expect(card(h, 'Token')).not.toContain('On this chain')
  })

  test('the side panel: own permissions, Token note, Name on this chain defaulting, Edit source only for market items', () => {
    const h = page({ installed: [{ ...onboarding, name: 'token' }] })
    const panel = /aria-label="Selected contract"[\s\S]*<\/aside>/.exec(h)![0]
    expect(panel).toContain('Token · Built-in · Built-in')
    expect(panel).toContain("This contract's own permissions")
    expect(panel).toContain('Separate from chain access. Each role starts as just you; change them from the contract afterwards.')
    expect(panel).toContain('Owner starts as you; hand it over with transferOwnership.')
    expect(panel).toContain('>Owner<')
    expect(panel).toContain('Name on this chain')
    expect(panel).toContain('value="token-2"')
    expect(panel).not.toContain('Edit source')
    expect(page({ select: items([kv], URL_)[builtins.length]!.key })).toContain('Edit source')
  })

  test('Onboarding on a local chain: the reason and a disabled deploy', () => {
    const h = page({ chain: local, select: builtins[1]!.key })
    expect(h).toContain('Onboarding can only be installed on Root.')
    expect(deployButton(h, 'Household ledger')).toContain('disabled=""')
  })

  test('not admin: no Deploy permission, deploy disabled', () => {
    const h = page({ canInstall: false })
    expect(h).toContain('You don’t have Deploy permission on Root.')
    expect(deployButton(h, 'Root')).toContain('disabled=""')
  })

  test('a market load error shows inline next to the built-in cards', () => {
    const h = page({ market: { url: URL_, entries: [], error: `${URL_}: 404` } })
    expect(h).toMatch(/role="alert"[^>]*>https:\/\/m\.test\/market\/index\.json: 404</)
    expect(h).toContain('>Token</span>')
    expect(h).toContain('>Onboarding</span>')
  })

  test('build: a built-in from the package; a market entry compiled from its source, with its recipe', async () => {
    const t = await build(builtins[0]!, URL_)
    expect(t.bytecode).toBe(MintableToken.bytecode)
    expect(t.recipe).toBe(`builtin:token;sha256=${await sha256Hex(hexToBytes(MintableToken.bytecode))}`)
    const source = 'contract A {} contract KeyValueStore {}'
    const f = (async (u: string) => u === 'https://m.test/market/KeyValueStore.sol' ? new Response(source) : new Response('', { status: 404 })) as unknown as typeof fetch
    const abi = [{ type: 'constructor', inputs: [], stateMutability: 'nonpayable' }]
    const compile = async () => ({ contracts: [{ file: 'f', name: 'A', abi: [], bytecode: '0x01' as const }, { file: 'f', name: 'KeyValueStore', abi, bytecode: '0x02' as const }], errors: [] })
    const m = await build(items([kv], URL_)[builtins.length]!, URL_, compile, f)
    expect(m).toEqual({ abi, bytecode: '0x02', recipe: `market:${URL_}#kv@v0.1;contract=KeyValueStore;sha256=${await sha256Hex(source)}` })
    const bad = async () => ({ contracts: [], errors: [{ severity: 'error' as const, message: 'ParserError: oops', line: 3 }] })
    await expect(build(items([kv], URL_)[builtins.length]!, URL_, bad, f)).rejects.toThrow('ParserError: oops')
  })
})

describe('AbiForm', () => {
  const two = [{ name: 'name_', type: 'string' }, { name: 'symbol_', type: 'string' }]
  test('(string,string) renders two inputs', () => {
    const h = html(<AbiForm inputs={two} values={['', '']} onChange={noop} />)
    expect(h.match(/<input/g)!.length).toBe(2)
    expect(h).toContain('name_')
    expect(h).toContain('symbol_')
  })
  test('parseArgs: bad values are an error, good ones args', () => {
    expect(parseArgs([{ name: 'n', type: 'uint256' }], ['abc'])).toHaveProperty('error')
    expect(parseArgs([{ name: 'n', type: 'uint256' }], [''])).toHaveProperty('error')
    expect(parseArgs([{ name: 'n', type: 'uint8' }], ['-1'])).toHaveProperty('error')
    expect(parseArgs([{ name: 'n', type: 'uint8' }], ['256'])).toHaveProperty('error')
    expect(parseArgs([{ name: 'a', type: 'address' }], [''])).toHaveProperty('error')
    expect(parseArgs([{ name: 'b', type: 'bool' }], ['yes'])).toHaveProperty('error')
    expect((parseArgs([{ name: 'n', type: 'uint256' }], ['abc']) as { error: string }).error).toContain('n')
    expect(parseArgs(
      [{ name: 'n', type: 'uint8' }, { name: 'i', type: 'int16' }, { name: 'a', type: 'address' }, { name: 's', type: 'string' }, { name: 'b', type: 'bool' }, { name: 'x', type: 'uint256[]' }],
      [' 255 ', '-3', me, 'hi', 'true', '[1, 2]'],
    )).toEqual({ args: [255n, -3n, me, 'hi', true, [1n, 2n]] })
    // above 2^53: exact, in arrays and tuple fields; strings that look like numbers stay strings
    expect(parseArgs([{ name: 'x', type: 'uint256[]' }], ['[1234567890123456789]'])).toEqual({ args: [[1234567890123456789n]] })
    const t = { name: 't', type: 'tuple', components: [{ name: 'n', type: 'uint256' }, { name: 's', type: 'string' }] }
    expect(parseArgs([t], ['{"n": 1234567890123456789, "s": "12 3"}'])).toEqual({ args: [{ n: 1234567890123456789n, s: '12 3' }] })
    expect(parseArgs([{ name: 'x', type: 'uint256[]' }], ['[1.5]'])).toHaveProperty('error')
  })
})

describe('contracts second tier', () => {
  test('Deploy to <chain>, disabled with the reason when not allowed; no chain asks for one', () => {
    const on = html(<ContractList chain={root} list={[]} canDeploy onDeploy={noop} onBrowse={noop} onOpen={noop} />)
    expect(on).toMatch(/<button type="button"(?![^>]*disabled)[^>]*>.*?Deploy to Root<\/button>/)
    const off = html(<ContractList chain={root} list={[]} canDeploy={false} onDeploy={noop} onBrowse={noop} onOpen={noop} />)
    expect(off).toMatch(/disabled=""[^>]*>.*?Deploy to Root<\/button>/)
    expect(off).toContain('You don’t have Deploy permission on Root.')
    const none = html(<ContractList onDeploy={noop} onBrowse={noop} onOpen={noop} />)
    expect(none).toMatch(/disabled=""[^>]*>.*?Deploy contract<\/button>/)
    expect(none).toContain('Select a chain to deploy contracts to it.')
  })
})
