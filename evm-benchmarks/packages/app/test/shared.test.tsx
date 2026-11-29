import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ChainRecord } from '@evmb/workspace'
import { chainFromSearch, openRefusalCopy } from '../src/chains/view'
import { App } from '../src/App'
import { Ctx, type AppState } from '../src/state'
import { ChainList, ChainPicker } from '../src/chains/ChainList'
import { ChainDetail } from '../src/chains/ChainDetail'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const mine = (o: Partial<ChainRecord> = {}): ChainRecord =>
  ({ id: '0e7a1f52-3c1d-4f7e-9a0b-6f2d8c4b1a90', name: 'Household ledger', desc: '', createdAt: 0, status: 'local', ...o })
const shared = (o: Partial<ChainRecord> = {}): ChainRecord =>
  ({ id: '4b9a2c1e-7d3f-4e8a-9b0c-1d2e3f4a5b6c', name: 'Chain 4b9a2c1e', desc: '', createdAt: 1, status: 'shared', ...o })
const detail = (o: { readable?: boolean; role?: 'admin' | 'writer' | 'reader'; error?: string } = {}) =>
  html(<ChainDetail chain={shared()} {...o} onSave={async () => {}} onDeploy={noop} onRetry={noop} onForget={noop} />)

describe('shared chains', () => {
  test('openRefusalCopy maps bad chain id, no such chain, no access to this chain', () => {
    expect(openRefusalCopy('bad chain id')).toBe('That isn’t a chain id.')
    expect(openRefusalCopy('no such chain')).toBe('There’s no chain with that id.')
    expect(openRefusalCopy('no access to this chain')).toBe('Your key can’t read that chain. Ask its owner to add you.')
    expect(openRefusalCopy('worker down')).toBe('worker down')
  })

  test('chain list has Your chains and Shared with you sections; empty shared shows "Nothing shared with you yet"', () => {
    const h = html(<ChainList chains={[mine()]} onPick={noop} onNew={noop} onOpen={noop} />)
    expect(h).toContain('Open a chain…')
    expect(h).toContain('Your chains')
    expect(h).toContain('Shared with you')
    expect(h).toContain('Nothing shared with you yet')
    expect(h).not.toContain('No chains yet')
    const s = html(<ChainList chains={[shared()]} onPick={noop} onNew={noop} onOpen={noop} />)
    expect(s).toContain('No chains yet')
    expect(s).not.toContain('Nothing shared with you yet')
    // the shared chain sits under Shared with you
    expect(s.indexOf('Chain 4b9a2c1e')).toBeGreaterThan(s.indexOf('Shared with you'))
  })

  test('a shared row shows the "Shared with you" badge', () => {
    const l = html(<ChainList chains={[shared()]} onPick={noop} onNew={noop} onOpen={noop} />)
    expect(l).toMatch(/Chain 4b9a2c1e<\/span><span[^>]*>Shared with you</)
    const p = html(<ChainPicker chains={[shared()]} selected={shared()} role="writer" onPick={noop} onNew={noop} onClear={noop} />)
    expect(p).toMatch(/background:#EEF4FF;color:#3538CD">Shared with you</)
    expect(p).toContain('You: Writer')
  })

  test('?chain=ABC opens Open a chain pre-filled and adds nothing', () => {
    expect(chainFromSearch('?chain=ABC')).toBe('ABC')
    expect(chainFromSearch('')).toBeUndefined()
    const g = globalThis as { location?: unknown }
    const opened: string[] = []
    const workspace = { chains: () => [], onChange: () => noop, openShared: async (id: string) => { opened.push(id); throw new Error('unused') } }
    const state = { workerUrl: 'http://127.0.0.1:8799', held: [], issuer: false, workspace, wallets: { list: () => [] }, setNotice: noop } as unknown as AppState
    g.location = { search: '?chain=ABC', href: 'http://localhost:5174/?chain=ABC' }
    try {
      const h = html(<Ctx.Provider value={state}><App /></Ctx.Provider>)
      expect(h).toContain('role="dialog"')
      expect(h).toContain('Open a chain')
      expect(h).toContain('Chain id')
      expect(h).toContain('value="ABC"')
      expect(opened).toEqual([])
    } finally { delete g.location }
  })

  test('shared chain detail shows "Shared with you. It lives in the cloud." and You: Reader', () => {
    const h = detail({ readable: true, role: 'reader' })
    expect(h).toContain('Shared with you. It lives in the cloud.')
    expect(h).toContain('You: Reader')
    expect(h).toContain('>Save changes<')
    expect(h).toContain('>Remove from this browser<')
    expect(h).not.toContain('Deployment')
    expect(h).not.toContain('You: Admin')
    expect(h).not.toContain('can’t read')
    expect(detail({ error: 'no such chain' })).toContain('no such chain')
    // pending, or a cancelled prompt: not shown as readable
    expect(detail({})).not.toContain('Shared with you. It lives in the cloud.')
  })

  test('a deployed chain by another key: no Admin in the list or picker (its role once read); its read error shows', () => {
    const me = '0x00000000000000000000000000000000000000a1', other = mine({ status: 'deployed', by: '0x00000000000000000000000000000000000000b2' })
    expect(html(<ChainList chains={[other]} me={me} onPick={noop} onNew={noop} onOpen={noop} />)).not.toContain('Admin')
    expect(html(<ChainPicker chains={[other]} selected={other} me={me} onPick={noop} onNew={noop} onClear={noop} />)).not.toContain('Admin')
    expect(html(<ChainPicker chains={[other]} selected={other} me={me} role="reader" onPick={noop} onNew={noop} onClear={noop} />)).toContain('You: Reader')
    // mine (any case) still says Admin
    const own = { ...other, by: me.toUpperCase().replace('0X', '0x') }
    expect(html(<ChainList chains={[own]} me={me} onPick={noop} onNew={noop} onOpen={noop} />)).toContain('Deployed · Admin')
    expect(html(<ChainPicker chains={[own]} selected={own} me={me} onPick={noop} onNew={noop} onClear={noop} />)).toContain('You: Admin')
    const err = html(<ChainDetail chain={other} me={me} error="Your key can’t read that chain. Ask its owner to add you." onSave={async () => {}} onDeploy={noop} onRetry={noop} />)
    expect(err).toContain('role="alert"')
    expect(err).toContain('Your key can’t read that chain.')
  })

  test('an unreadable shared chain shows "Your key can’t read this chain any more." and Remove from this browser', () => {
    const h = detail({ readable: false })
    expect(h).toContain('Your key can’t read this chain any more.')
    expect(h).toContain('>Remove from this browser<')
    expect(h).not.toContain('Shared with you. It lives in the cloud.')
    expect(h).not.toContain('You: ')
  })
})
