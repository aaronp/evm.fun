import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { parseAbi } from 'viem'
import type { ChainRecord, ContractView } from '@evmb/workspace'
import { AbiPanel, EventsPanel, ReadWritePanel } from '../src/contracts/ContractDetail'
import { contractCard } from '../src/contracts/view'
import { ChainDetail } from '../src/chains/ChainDetail'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const me = '0x1234567890abcdef1234567890abcdef12345678' as const
const URL_ = 'https://m.test/market/index.json'
const SHA = 'ab'.repeat(32)
// KeyValueStore's ABI (examples/market/KeyValueStore.sol), plus a payable function that mustn't be listed
const abi = parseAbi([
  'event Set(string key, string value, address indexed by)',
  'event Removed(string key, address indexed by)',
  'event Writer(address indexed who, bool added)',
  'function set(string key, string value)',
  'function get(string key) view returns (string)',
  'function remove(string key)',
  'function keys() view returns (string[])',
  'function addWriter(address who)',
  'function removeWriter(address who)',
  'function writers() view returns (address[])',
  'function tip() payable',
])
const kv: ContractView = { name: 'kv', address: '0x9999000000000000000000000000000000005678', recipe: `market:${URL_}#kv@v0.1;contract=KeyValueStore;sha256=${SHA}`, params: '', access: me }
const market = { url: URL_, entries: [{ id: 'kv', name: 'Key–value store', type: 'Storage', version: 'v0.1', roles: [], desc: '', source: 'KeyValueStore.sol' }] }
type Got = { resolved?: Parameters<typeof ReadWritePanel>[0]['resolved']; events?: Parameters<typeof EventsPanel>[0]['events'] }
// the app view's Read & write, Events and ABI panels together
const page = (o: Got = {}) => html(<><ReadWritePanel resolved={o.resolved} />{o.resolved && 'abi' in o.resolved && <EventsPanel events={o.events} />}<AbiPanel contract={kv} market={market} resolved={o.resolved} /></>)
const section = (h: string, name: string) => new RegExp(`<section aria-label="${name}"[\\s\\S]*?</section>`).exec(h)?.[0] ?? ''
const fns = (s: string) => [...s.matchAll(/<h4[^>]*>([^<]*)</g)].map((m) => m[1])

describe('contract panels', () => {
  test('Read lists the view functions and Write the nonpayable ones; payable ones aren\'t listed', () => {
    const h = page({ resolved: { abi }, events: [] })
    expect(fns(section(h, 'Read'))).toEqual(['get', 'keys', 'writers'])
    expect(fns(section(h, 'Write'))).toEqual(['set', 'remove', 'addWriter', 'removeWriter'])
    expect(h).not.toContain('>tip<')
    expect(section(h, 'Read')).toContain('>Call</button>')
    expect(section(h, 'Write')).toContain('>Send</button>')
    // get's input from AbiForm
    expect(section(h, 'Read')).toMatch(/key <span[^>]*>string</)
  })

  test('ABI keeps name, address, params and the recipe, with the market source as a link; then the ABI', () => {
    const h = page({ resolved: { abi } })
    expect(h).toContain('>kv<')
    expect(h).toContain('&quot;name&quot;: &quot;writers&quot;')
    expect(h).toContain('0x9999000000000000000000000000000000005678')
    expect(h).toContain(kv.recipe)
    expect(h).toContain('href="https://m.test/market/KeyValueStore.sol"')
  })

  test('events show decoded name, args and block, newest first as given; none → No events yet', () => {
    const h = section(page({ resolved: { abi }, events: [
      { name: 'Set', args: { key: 'colour', value: 'blue', by: me }, block: 7, tx: '0x01' },
      { name: 'Writer', args: { who: me, added: true }, block: 3, tx: '0x02' },
    ] }), 'Events')
    expect(h).toContain('>Set<')
    expect(h).toContain(`key: colour, value: blue, by: ${me}`)
    expect(h).toContain('Block 7')
    expect(h.indexOf('>Set<')).toBeLessThan(h.indexOf('>Writer<'))
    expect(section(page({ resolved: { abi }, events: [] }), 'Events')).toContain('No events yet')
  })

  test('changed and missing show their copy and no functions; none is the read-only detail', () => {
    const changed = page({ resolved: { changed: true } })
    expect(changed).toContain('The source has changed since this contract was deployed, so its functions can’t be shown.')
    expect(changed).not.toContain('aria-label="Read"')
    expect(changed).not.toContain('aria-label="Events"')
    const missing = page({ resolved: { missing: true } })
    expect(missing).toContain('This contract’s source isn’t available in this browser.')
    expect(missing).not.toContain('aria-label="Write"')
    // resolution threw (a compile failure): its reason, not the missing copy
    const failed = page({ resolved: { error: 'worker failed' } })
    expect(failed).toContain('worker failed')
    expect(failed).not.toContain('This contract’s source isn’t available in this browser.')
    expect(failed).not.toContain('aria-label="Write"')
    const none = page({ resolved: { none: true } })
    expect(none).not.toContain('aria-label="Read"')
    expect(none).toContain('This contract has no recipe, so its functions can’t be shown.')
    expect(none).toContain(kv.recipe)
  })

  test('an installed contract is typed by its recipe: a built-in\'s type, a market entry\'s, else Custom', () => {
    const v = (recipe: string, name = 'x'): ContractView => ({ ...kv, name, recipe })
    expect(contractCard(v(`builtin:token;sha256=${SHA}`), 'Root').type).toBe('Token')
    expect(contractCard(v(`builtin:token;sha256=${SHA}`), 'Root').sub).toBe('Token · Root')
    expect(contractCard(kv, 'Root', market).type).toBe('Storage')
    // not in the current index (or another index): Custom
    expect(contractCard(kv, 'Root').type).toBe('Custom')
    expect(contractCard(kv, 'Root', { url: 'https://other.test/index.json', entries: market.entries }).type).toBe('Custom')
    expect(contractCard(v('onboarding', 'onboarding'), 'Root').type).toBe('Custom')
    expect(contractCard(v('kv@1', 'ledger'), 'Root').type).toBe('Custom')
  })

  test('a deployed chain whose names weren\'t copied offers Retry copying names', () => {
    const c: ChainRecord = { id: 'c1', name: 'Household', desc: '', createdAt: 0, status: 'deployed', deployedAt: 0, error: 'names not copied: x' }
    const h = html(<ChainDetail chain={c} me={me} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    expect(h).toContain('names not copied: x')
    expect(h).toContain('>Retry copying names</button>')
    expect(html(<ChainDetail chain={{ ...c, error: undefined }} me={me} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)).not.toContain('Retry copying names')
  })
})
