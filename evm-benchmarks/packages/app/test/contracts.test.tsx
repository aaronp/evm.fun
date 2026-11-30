import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ContractView } from '@evmb/workspace'
import { Shell } from '../src/App'
import { contractCard } from '../src/contracts/view'
import { ContractDetail } from '../src/contracts/ContractDetail'
import { OnboardingPage } from '../src/onboarding/OnboardingPage'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const ONB = '0x5000000000000000000000000000000000000005'
const me = '0x1234567890abcdef1234567890abcdef12345678' as const
const onboarding: ContractView = { name: 'onboarding', address: '0xAbCdEf0000000000000000000000000000001234', recipe: 'onboarding', params: '', access: me }
const ledger: ContractView = { name: 'ledger', address: '0x9999000000000000000000000000000000005678', recipe: 'kv@1', params: '{"owner":"me"}', access: me }
const profile = { open: false, me, keys: [me], onToggle: noop, onChoose: noop, onLock: noop }
const shell = (o: { section?: 'chains' | 'contracts'; contractCount?: number }) => html(
  <Shell navOpen onToggleNav={noop} section={o.section ?? 'chains'} onSection={noop} chainCount={2} contractCount={o.contractCount} profile={profile} workerUrl="http://127.0.0.1:8799" />,
)

describe('contracts', () => {
  test('contractCard: the kind by recipe; an unknown or empty recipe (even named onboarding) has the Custom look', () => {
    expect(contractCard(onboarding, 'Root')).toEqual({ name: 'onboarding', type: 'Custom', sub: 'Custom · Root', perm: 'Chain access', short: '0xAbCd…1234' })
    expect(contractCard(ledger, 'Household')).toEqual({ name: 'ledger', type: 'Custom', sub: 'Custom · Household', perm: 'Chain access', short: '0x9999…5678' })
  })

  test('nav shows Contracts under Chains with the selected chain\'s count, and no Onboarding item', () => {
    const h = shell({ section: 'contracts', contractCount: 3 })
    const labels = [...h.matchAll(/<nav[\s\S]*?<\/nav>/g)][0]![0]
    expect([...labels.matchAll(/aria-label="([^"]*)" title/g)].map((m) => m[1])).toEqual(['Contacts', 'Chains', 'Contracts', 'Wallets'])
    expect(labels).toMatch(/aria-current="page"[^>]*aria-label="Contracts"[\s\S]*>3<\/span><\/button>/)
    expect(h).not.toContain('Onboarding')
    // not loaded yet: no number
    expect(shell({}).match(/<nav[\s\S]*?<\/nav>/)![0]).toMatch(/>Contracts<\/span><\/button>/)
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
