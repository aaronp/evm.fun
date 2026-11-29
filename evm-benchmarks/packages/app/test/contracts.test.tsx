import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ChainRecord, ContractView } from '@evmb/workspace'
import { Shell } from '../src/App'
import { contractCard } from '../src/contracts/view'
import { ContractList, ContractsPage } from '../src/contracts/ContractsPage'
import { ContractDetail } from '../src/contracts/ContractDetail'
import { OnboardingPage } from '../src/onboarding/OnboardingPage'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const ONB = '0x5000000000000000000000000000000000000005'
const me = '0x1234567890abcdef1234567890abcdef12345678' as const
const root: ChainRecord = { id: 'root', name: 'Root', desc: '', createdAt: 0, status: 'shared' }
const local: ChainRecord = { id: '0e7a1f52-3c1d-4f7e-9a0b-6f2d8c4b1a90', name: 'Household ledger', desc: '', createdAt: 1, status: 'local' }
const onboarding: ContractView = { name: 'onboarding', address: '0xAbCdEf0000000000000000000000000000001234', recipe: 'onboarding', params: '', access: me }
const ledger: ContractView = { name: 'ledger', address: '0x9999000000000000000000000000000000005678', recipe: 'kv@1', params: '{"owner":"me"}', access: me }
const profile = { open: false, me, keys: [me], onToggle: noop, onChoose: noop, onGenerate: noop, onImport: noop, onLock: noop }
const shell = (o: { section?: 'chains' | 'contracts'; contractCount?: number }) => html(
  <Shell navOpen onToggleNav={noop} section={o.section ?? 'chains'} onSection={noop} chainCount={2} contractCount={o.contractCount} profile={profile} workerUrl="http://127.0.0.1:8799" />,
)

describe('contracts', () => {
  test('contractCard maps onboarding to the Onboarding template and others to Custom', () => {
    expect(contractCard(onboarding, 'Root')).toEqual({
      name: 'Onboarding', type: 'Access', sub: 'Access · Root',
      desc: 'Issues access codes that let someone deploy a chain of their own. Set how long each code lasts and how many deployments it allows.',
      perm: 'Own rules · 1 role', short: '0xAbCd…1234', opensOnboarding: true,
    })
    expect(contractCard(ledger, 'Household')).toEqual({
      name: 'ledger', type: 'Custom', sub: 'Custom · Household', desc: '', perm: 'Chain access', short: '0x9999…5678', opensOnboarding: false,
    })
  })

  test('nav shows Contracts under Chains with the selected chain\'s count, and no Onboarding item', () => {
    const h = shell({ section: 'contracts', contractCount: 3 })
    const labels = [...h.matchAll(/<nav[\s\S]*?<\/nav>/g)][0]![0]
    expect([...labels.matchAll(/aria-label="([^"]*)" title/g)].map((m) => m[1])).toEqual(['Contacts', 'Chains', 'Contracts'])
    expect(labels).toMatch(/aria-current="page"[^>]*aria-label="Contracts"[\s\S]*>3<\/span><\/button>/)
    expect(h).not.toContain('Onboarding')
    // not loaded yet: no number
    expect(shell({}).match(/<nav[\s\S]*?<\/nav>/)![0]).toMatch(/>Contracts<\/span><\/button>/)
  })

  test('no chain selected shows "Choose a chain to see its contracts."', () => {
    expect(html(<ContractsPage onOpen={noop} />)).toContain('Choose a chain to see its contracts.')
  })

  test('a local chain lists its contracts like any other', () => {
    expect(html(<ContractsPage chain={local} list={[]} onOpen={noop} />)).toContain('No contracts yet')
    const h = html(<ContractsPage chain={local} list={[ledger]} onOpen={noop} />)
    expect(h).toContain('Custom · Household ledger')
    expect(h).not.toContain('Deploy this chain to add contracts.')
  })

  test('a chain\'s contracts show as cards and the second-tier list, grouped by type; errors inline', () => {
    const h = html(<ContractsPage chain={root} list={[onboarding, ledger]} onOpen={noop} />)
    expect(h).toContain('All contracts')
    expect(h).toContain('Access · Root')
    expect(h).toContain('Own rules · 1 role')
    expect(h).toContain('Chain access')
    expect(h).toContain('0xAbCd…1234')
    const l = html(<ContractList chain={root} list={[onboarding, ledger]} onDeploy={noop} onBrowse={noop} onOpen={noop} />)
    expect(l).toMatch(/All contracts<\/span>[\s\S]*>2</)
    expect(l.indexOf('>Access<')).toBeLessThan(l.indexOf('>Onboarding<'))
    expect(l.indexOf('>Custom<')).toBeLessThan(l.indexOf('>ledger<'))
    expect(html(<ContractsPage chain={root} error="no access to this chain" onOpen={noop} />)).toContain('no access to this chain')
  })

  test('opening onboarding on Root shows the Onboarding page with header "Access · Root"', () => {
    const h = html(<OnboardingPage chainName="Root" issuer plain={new Map()} onNotice={noop} prime={noop} contract={ONB} />)
    expect(h).toContain('>Onboarding</h2>')
    expect(h).toContain('Access · Root')
    expect(h).toContain('Issue code')
  })

  test('a non-issuer sees "Only people with this contract’s Issuer role can see its codes." and no Issue code', () => {
    const h = html(<OnboardingPage chainName="Root" issuer={false} plain={new Map()} onNotice={noop} prime={noop} contract={ONB} />)
    expect(h).toContain('Only people with this contract’s Issuer role can see its codes.')
    expect(h).not.toContain('Issue code')
  })

  test('another contract\'s detail shows name, address, recipe and params', () => {
    const h = html(<ContractDetail contract={ledger} chainName="Household" />)
    expect(h).toContain('>ledger<')
    expect(h).toContain('Custom · Household')
    expect(h).toContain('0x9999000000000000000000000000000000005678')
    expect(h).toContain('kv@1')
    expect(h).toContain('{&quot;owner&quot;:&quot;me&quot;}')
  })
})
