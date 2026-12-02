import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ChainRecord } from '@evmb/workspace'
import { afterCreate, afterDeployError, checkChainName, deployedNotice, codeFromSearch, linkDialog, refusalCopy } from '../src/chains/view'
import { App } from '../src/App'
import { Modal } from '../src/shell/Modal'
import { Ctx, type AppState } from '../src/state'
import { ChainList } from '../src/chains/ChainList'
import { ChainDetail } from '../src/chains/ChainDetail'
import { DeployModal } from '../src/chains/DeployModal'
import { defaultKey } from '../src/identity/IdentityCard'
import { NewChainModal, govChoice } from '../src/chains/NewChainModal'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const chain = (o: Partial<ChainRecord> = {}): ChainRecord =>
  ({ id: '0e7a1f52-3c1d-4f7e-9a0b-6f2d8c4b1a90', name: 'Household ledger', desc: '', createdAt: 0, status: 'local', ...o })

describe('chains', () => {
  test('view: refusal reason → copy', () => {
    expect(refusalCopy('code expired')).toBe('That code has expired. Ask for a new one.')
    expect(refusalCopy('code used up')).toBe('That code has no deployments left.')
    expect(refusalCopy('code revoked')).toBe('That code was revoked.')
    expect(refusalCopy('no such code')).toBe("That code isn't valid. Check it and try again.")
    expect(refusalCopy('bad code')).toBe("That code isn't valid. Check it and try again.")
    expect(refusalCopy('worker down')).toBe('worker down') // unknown: as given
  })

  test('chain list renders local and deployed chains with their badges', () => {
    const h = html(<ChainList chains={[chain(), chain({ id: 'b', name: 'Team escrow', status: 'deployed', deployedAt: 0 })]} selected="b" onPick={noop} onNew={noop} />)
    expect(h).toContain('New chain')
    expect(h).toContain('Your chains')
    expect(h).toContain('Household ledger')
    expect(h).toContain('>Local<')
    expect(h).toContain('Team escrow')
    expect(h).toContain('>Deployed<')
    // my role is the chain's contracts' answer (the picker and detail), never guessed in the list
    expect(h).not.toContain('Admin')
    expect(h).toContain('aria-current="true"')
    expect(html(<ChainList chains={[]} onPick={noop} onNew={noop} />)).toContain('No chains yet')
  })

  test('New chain: Governed by Wallet, Key and Name for this key; the first wallet preselected, its label the name', () => {
    const h = html(<NewChainModal chains={[]} wallets={[{ id: 'this-browser', label: 'This browser' }, { id: 'ledger', label: 'Ledger' }]} onKeys={async () => []} onCreate={async () => {}} onClose={noop} />)
    expect(h).toContain('Governed by')
    expect(h).toContain('>Wallet<')
    expect(h).toContain('Name for this key')
    expect(h).toContain('<option value="this-browser" selected="">This browser</option>')
    expect(h).toContain('value="This browser"')
    expect(h).not.toContain('paste')
  })

  test('New chain: ＋ New key for a wallet that can generate (This browser), not for one that can’t', () => {
    const tb = { id: 'this-browser', label: 'This browser' }, led = { id: 'ledger', label: 'Ledger' }
    const m = (wallets: typeof tb[]) => html(<NewChainModal chains={[]} wallets={wallets} generators={['this-browser']} onNewKey={async () => '0x1' as never} onKeys={async () => []} onCreate={async () => {}} onClose={noop} />)
    expect(m([tb, led])).toMatch(/<button[^>]*>＋ New key<\/button>/)
    expect(m([led, tb])).not.toContain('New key')
  })

  test('New chain: with a protection, ＋ New key is the Generate split button (choose protection)', () => {
    const tb = { id: 'this-browser', label: 'This browser' }
    const h = html(<NewChainModal chains={[]} wallets={[tb]} generators={['this-browser']} onNewKey={async () => '0x1' as never} protection={{ value: 'passkey-prf', onChange: noop }} onKeys={async () => []} onCreate={async () => {}} onClose={noop} />)
    expect(h).toContain('New key</button>')
    expect(h).toContain('aria-label="Choose protection"')
  })

  test('default governor: me when the wallet holds it, else its first key; the choice is trimmed', () => {
    const k = (address: string) => ({ address, label: '' }) as never
    const [a, b, me] = ['0xA1', '0xB2', '0xC3']
    expect(defaultKey([k(a), k(me)], me as never)).toBe(me)
    expect(defaultKey([k(a), k(b)], me as never)).toBe(a)
    expect(defaultKey([], me as never)).toBe('')
    expect(govChoice('ledger', a, '  Ledger ')).toEqual({ wallet: 'ledger', key: a, name: 'Ledger' })
  })

  test('deploy modal hides Vouch for non-issuers', () => {
    const base = { chain: chain(), onDeploy: async () => {}, onClose: noop }
    const h = html(<DeployModal {...base} issuer={false} />)
    expect(h).toContain('Someone gave me a code')
    expect(h).toContain('An admin issued you a code.')
    expect(h).not.toContain('Vouch')
    const i = html(<DeployModal {...base} issuer initialMode="vouch" />)
    expect(i).toContain('Vouch')
    expect([...i.matchAll(/<option[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Root'])
  })

  test('?code=205117 pre-fills "205 117" in the deploy modal', () => {
    expect(codeFromSearch('?code=205117')).toBe('205 117')
    expect(codeFromSearch('?code=let-sue-in')).toBe('LETSUEIN')
    expect(codeFromSearch('')).toBeUndefined()
    const h = html(<DeployModal chain={chain()} issuer={false} initialCode={codeFromSearch('?code=205117')} onDeploy={async () => {}} onClose={noop} />)
    expect(h).toContain('value="205 117"')
  })

  test('?code= link: App opens New chain and creates nothing; after create, Deploy opens with "205 117"', () => {
    const g = globalThis as { location?: unknown }
    const created: string[] = []
    const workspace = { chains: () => [], onChange: () => noop, createChain: async (n: string) => { created.push(n); throw new Error('unused') } }
    const state = { workerUrl: 'http://127.0.0.1:8799', held: [], walletKeys: {}, issuer: false, workspace, wallets: { list: () => [] }, setNotice: noop } as unknown as AppState
    g.location = { search: '?code=205117', href: 'http://localhost:5174/?code=205117' }
    try {
      const h = html(<Ctx.Provider value={state}><App /></Ctx.Provider>)
      expect(h).toContain('role="dialog"')
      expect(h).toContain('It starts local, in this browser. You can deploy it later.')
      expect(created).toEqual([])
    } finally { delete g.location }
    // the App's transitions: start, then after the user creates chain "c1"
    expect(linkDialog(codeFromSearch('?code=205117'))).toEqual({ kind: 'new' })
    expect(linkDialog(codeFromSearch(''))).toBeUndefined()
    const next = afterCreate(codeFromSearch('?code=205117'), 'c1')
    expect(next).toEqual({ kind: 'deploy', id: 'c1', code: '205 117' })
    expect(afterCreate(undefined, 'c1')).toBeUndefined()
    const d = html(<DeployModal chain={chain({ id: 'c1' })} issuer={false} initialCode={next?.kind === 'deploy' ? next.code : undefined} onDeploy={async () => {}} onClose={noop} />)
    expect(d).toContain('value="205 117"')
  })

  test('a deploy that lands: the notice names the chain, nothing about access (grants carry over)', () => {
    expect(deployedNotice('Household')).toBe('Household is deployed.')
  })

  test('a failed deploy: unfinished closes; else the modal shows it', () => {
    expect(afterDeployError('unfinished')).toEqual({ close: true })
    expect(afterDeployError('local')).toEqual({ close: false })
    expect(afterDeployError(undefined)).toEqual({ close: false })
  })

  test('a modal that can\'t close (deploy in flight) disables Close and Cancel', () => {
    const m = (canClose?: boolean) => html(<Modal title="t" intro="i" confirmLabel="Go" canConfirm={false} canClose={canClose} onConfirm={noop} onClose={noop} />)
    expect([...m(false).matchAll(/<button type="button"[^>]*disabled/g)].length).toBe(2)
    expect(m()).not.toMatch(/<button type="button"[^>]*disabled/)
  })

  test('general: name and description are editable with Save changes; a rename may keep its own name', () => {
    const h = html(<ChainDetail chain={chain({ desc: 'Bills' })} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    expect(h).toContain('value="Household ledger"')
    expect(h).toContain('value="Bills"')
    expect(h).toContain('>Save changes<')
    expect(h).not.toMatch(/<input[^>]*disabled/)
    expect(checkChainName([chain()], 'household ledger', chain().id)).toBeNull()
    expect(checkChainName([chain()], 'household ledger')).toBe('You already have a chain called “household ledger”.')
  })

  test('unfinished shows Retry', () => {
    const h = html(<ChainDetail chain={chain({ status: 'unfinished', error: 'create failed' })} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    expect(h).toContain("Your code was accepted but the chain wasn't created: create failed")
    expect(h).toContain('>Retry<')
    expect(h).not.toContain('Deploy chain…')
    const l = html(<ChainDetail chain={chain()} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    expect(l).toContain('Local only')
    expect(l).toContain('Deploy chain…')
    const d = html(<ChainDetail chain={chain({ status: 'deployed', deployedAt: Date.now() })} admin onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    expect(d).toContain('Deployed and syncing')
    expect(d).toContain('Deployed just now')
    expect(d).toContain('Current key: Admin')
  })

  test('unfinished: Retry whoever sent the deploy; a non-admin (from the contracts) sees it disabled with the chain\'s reason; Current key: Admin only from the contracts', () => {
    const sue = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4', bob = '0xAb8483F64d9C6d1EcF9b849Ae677dD3315835cb2'
    const why = 'Only members of admins can add here.'
    const u = (admin?: boolean) => html(<ChainDetail chain={chain({ status: 'unfinished', error: 'network', by: sue as never })} me={bob} admin={admin} refusal={admin === false ? why : undefined} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    for (const h of [u(), u(false), u(true)]) {
      expect(h).toContain('>Retry<')
      expect(h).not.toContain('another key')
    }
    expect(u(false)).toMatch(/<button[^>]*disabled=""[^>]*title="Only members of admins can add here\."[^>]*>Retry</)
    expect(u(true)).not.toMatch(/<button[^>]*disabled[^>]*>Retry</)
    expect(u()).not.toMatch(/<button[^>]*disabled[^>]*>Retry</)
    expect(u(false)).not.toContain('Current key: Admin')
    expect(u(true)).toContain('Current key: Admin')
    // Deploy chain… the same way
    const l = html(<ChainDetail chain={chain()} admin={false} refusal={why} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    expect(l).toMatch(/<button[^>]*disabled=""[^>]*title="Only members of admins can add here\."[^>]*>Deploy chain…</)
  })
})
