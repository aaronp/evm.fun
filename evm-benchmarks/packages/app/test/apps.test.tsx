import { afterEach, describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { Abi } from 'viem'
import { MintableToken } from '@evmb/contracts'
import { defaultMapping, mappingText, type ChainRecord, type ContractView, type Workspace } from '@evmb/workspace'
import { AppsPage, savedView } from '../src/apps/AppsPage'
import { CollectionView } from '../src/apps/CollectionView'
import { groupApps, type Collection } from '../src/apps/group'
import { InstallDialog, nameRefusal } from '../src/apps/InstallDialog'
import { available, kinds } from '../src/apps/kinds'
import { MarketDialog } from '../src/studio/DeployPage'
import type { MarketEntry } from '../src/studio/market'
import { Ctx, type AppState } from '../src/state'
import { AppView } from '../src/apps/AppView'
import { TYPES } from '../src/contracts/view'
import { KeyEntriesCard } from '../src/keyentries/KeyEntriesCard'
import { Controls } from '../src/keygroups/KeyGroupView'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const SHA = 'ab'.repeat(32)
const URL_ = 'https://m.test/market/index.json'
const root: ChainRecord = { id: 'root', name: 'Root', desc: '', createdAt: 0, status: 'shared' }
const view = (name: string, recipe: string, n = 1): ContractView => ({ name, address: `0x${String(n).padStart(40, '0')}`, recipe, params: '', access: '0x0000000000000000000000000000000000000002', meta: {} })
const builtin = (name: string, id: string, n?: number) => view(name, `builtin:${id};sha256=${SHA}`, n)
const kv: MarketEntry = { id: 'kv', name: 'Key-value store', type: 'Storage', version: 'v0.1', roles: ['Writer'], desc: 'A store.', source: 'KeyValueStore.sol' }
const market = { url: URL_, entries: [kv] }
const installed = [builtin('keys', 'key-entries', 1), builtin('admins', 'key-group', 2), view('bench', '', 3)]
const page = (o: Partial<Parameters<typeof AppsPage>[0]> = {}) => html(
  <AppsPage chain={root} installed={installed} summaries={{ keys: '3 keys', admins: '2 members' }} market={market} canInstall
    onOpen={noop} onInstall={noop} onCreate={noop} onMarket={noop} {...o} />,
)
const setStorage = (s: unknown) => Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { if (s instanceof Error) throw s; return s } })
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
afterEach(() => { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete (globalThis as { localStorage?: unknown }).localStorage })

describe('the Contracts screen', () => {
  test('installed cards show the label, then summary · kind name; an unknown recipe has the Custom look', () => {
    const h = page()
    expect(h).toContain('>keys<')
    expect(h).toContain('3 keys · Key entries')
    expect(h).toMatch(/>Key groups<\/b><small[^>]*>1 group</)
    expect(h).toMatch(/>Other contracts<\/b><small[^>]*>1 contract</)
  })

  test('one card per app: a collection shows its plural and count; a multi kind is still under Available', () => {
    const h = page({ installed: [...installed, builtin('ops', 'key-group', 4)] })
    expect(h).toMatch(/>Key groups<\/b><small[^>]*>2 groups</)
    expect(h).not.toContain('>admins<')
    expect(h).toMatch(/>Other contracts<\/b><small[^>]*>1 contract</)
    expect(h.split('class="card"').length - 1).toBe(3)
    expect(h).toMatch(/>Key group<\/b><small[^>]*>Built-in</)
  })

  test('the Available divider precedes the wireframes with + Install; Create your own is the last card', () => {
    const h = page()
    const n = available(root, installed, market).length
    expect(h.split('+ Install').length - 1).toBe(n)
    expect(h.indexOf('>Available<')).toBeLessThan(h.indexOf('+ Install'))
    expect(h.lastIndexOf('+ Install')).toBeLessThan(h.indexOf('Create your own'))
    expect(h).toContain('Marketplace…')
    // a single already installed isn't offered; Key group (multi) still is
    expect(h).not.toMatch(/>Key entries<\/b>/)
    expect(h).toMatch(/>Key group<\/b>/)
    expect(h).toMatch(/>Key-value store<\/b><small[^>]*>Marketplace</)
  })

  test('the toggle: All, Installed 3, Available N; Installed remembered hides Available', () => {
    const h = page()
    expect(h).toContain('>All<')
    expect(h).toContain('Installed 3')
    expect(h).toContain(`Available ${available(root, installed, market).length}`)
    setStorage({ getItem: (k: string) => (k === 'contracts-view' ? 'Installed' : null), setItem: noop })
    const only = page()
    expect(only).not.toContain('+ Install')
    expect(only).not.toContain('Create your own')
    expect(only).toContain('3 keys · Key entries')
  })

  test('savedView: a throwing localStorage → All', () => {
    setStorage(new Error('denied'))
    expect(savedView()).toBe('All')
    setStorage({ getItem: () => 'nonsense' })
    expect(savedView()).toBe('All')
    setStorage({ getItem: () => 'Available' })
    expect(savedView()).toBe('Available')
  })

  test('signed out: the sign-in notice in place of the grid; Available still lists the kinds', () => {
    const h = page({ installed: undefined, error: 'Sign in to read Root.', canInstall: false, denied: 'Sign in to add' })
    expect(h).toContain('Sign in to read Root.')
    expect(h).toContain('title="Sign in to add"')
    expect(h).toContain('+ Install')
    expect(h).not.toContain('Deploy permission')
  })

  test('no permission: the existing copy, Install disabled', () => {
    const h = page({ canInstall: false })
    expect(h).toContain('You don’t have Deploy permission on Root.')
    expect(h).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>)[\s\S])*\+ Install/)
  })

  test('not a chain admin: the contract\'s reason as the note and on each disabled + Install', () => {
    const h = page({ canInstall: false, denied: 'Only members of admins can add here.' })
    expect(h).toContain('>Only members of admins can add here.</p>')
    expect(h).toMatch(/<button[^>]*disabled[^>]*title="Only members of admins can add here."|<button[^>]*title="Only members of admins can add here."[^>]*disabled/)
  })

  test('no chain selected', () => {
    expect(page({ chain: undefined })).toContain('Choose a chain to see its contracts.')
  })
})

describe('each built-in kind installs through its workspace call', () => {
  const calls: string[] = []
  const ws = new Proxy({}, { get: (_, k) => async () => { calls.push(String(k)) } }) as unknown as Workspace
  const want: Record<string, string> = {
    policy: 'setupChain', 'key-entries': 'setupChain', profile: 'setupIdentity', sessions: 'setupIdentity',
    'key-group': 'createKeyGroup', token: 'install', onboarding: 'install', 'http-api': 'addApi',
  }
  for (const [id, call] of Object.entries(want)) {
    test(`${id} → ${call}`, async () => {
      calls.length = 0
      const k = kinds().find((x) => x.id === id)!
      await k.install!(ws, root, { name: 'x', values: { target_: installed[0]!.address, routes_: 'r: get()' }, target: installed[0] })
      expect(calls).toEqual([call])
    })
  }
  test('HTTP API with blank routes: the default mapping of its target\'s ABI', async () => {
    const tok = builtin('tok', 'token', 7)
    let got: { routes?: string } = {}
    const w = { addApi: async (_: string, a: { routes: string }) => { got = a } } as unknown as Workspace
    const k = kinds().find((x) => x.id === 'http-api')!
    await k.install!(w, root, { name: 'tok-api', values: { target_: tok.address, routes_: '' }, target: tok, abi: async () => ({ abi: MintableToken.abi as Abi }) })
    expect(got.routes).toBe(mappingText(defaultMapping(MintableToken.abi as Abi)))
    // no contract chosen: refused, nothing added
    got = {}
    expect(k.install!(w, root, { name: 'x', values: { routes_: '' } })).rejects.toThrow('Choose a contract.')
    expect(got).toEqual({})
  })
})

describe('the Install dialog', () => {
  const state = { me: undefined, workspace: {}, setNotice: noop, prime: noop } as unknown as AppState
  const dialog = (id: string, list = installed) => html(<Ctx.Provider value={state}>
    <InstallDialog kind={kinds().find((k) => k.id === id)!} chain={root} installed={[...list, builtin('kv-api', 'http-api', 4)]} market={market} onDone={noop} onClose={noop} />
  </Ctx.Provider>)

  test('Token needs a name and a symbol; a taken name is refused before any prompt', () => {
    expect(dialog('token')).toMatch(/<button type="submit" disabled/)
    expect(nameRefusal(' keys ', ['keys', 'admins'])).toBe('That name is taken.')
    expect(nameRefusal('tok', ['keys'])).toBe('')
  })

  test('HTTP API: its target is a required pick of the chain\'s contracts (not an API); name from defaultName', () => {
    const h = dialog('http-api')
    expect(h).toContain('Install HTTP API')
    expect(h).toContain('Choose a contract…')
    expect(h).toContain('>keys</option>')
    // plan 42: by its label
    expect(dialog('http-api', [{ ...installed[0]!, meta: { label: 'Signing keys' } }])).toContain('>Signing keys</option>')
    expect(h).not.toContain('>kv-api</option>')
    expect(h).toContain('value="http-api"')
    expect(h).toMatch(/<button type="submit" disabled/)
  })

  test('a single: no name to choose', () => {
    const h = dialog('policy')
    expect(h).toContain('Install Policy')
    expect(h).not.toContain('Name on this chain')
  })

  test('Onboarding issuers default to me, else admins, else blank', () => {
    const issuers = (inst: ContractView[]) => kinds().find((k) => k.id === 'onboarding')!.params!({ chain: root, installed: inst })[0]!.value
    const me = builtin('me', 'key-group', 4)
    expect(issuers([builtin('admins', 'key-group', 2), me])).toBe(me.address)
    expect(issuers([builtin('admins', 'key-group', 2)])).toBe(builtin('admins', 'key-group', 2).address)
    expect(issuers([])).toBe('')
  })

  test('Token: name and its params', () => {
    const h = dialog('token')
    expect(h).toContain('Name on this chain')
    expect(h).toContain('value="token"')
    expect(h).toContain('>Symbol')
  })
})

describe('a collection', () => {
  const groups = [builtin('admins', 'key-group', 2), builtin('ops', 'key-group', 4)]
  const entry = groupApps(groups)[0] as Collection
  const coll = (o: Partial<Parameters<typeof CollectionView>[0]> = {}) => html(
    <CollectionView entry={entry} summaries={{ admins: '2 members' }} canInstall onBack={noop} onOpen={noop} onNew={noop} {...o} />)

  test('Contracts / Key groups; a table of its instances: Name, Address, summary; New key group; no gear', () => {
    const h = coll()
    expect(h).toMatch(/>Contracts<\/button>\s*\/\s*<span>Key groups</)
    expect(h).toMatch(/<th[^>]*>Name<\/th><th[^>]*>Address<\/th><th[^>]*>Summary</)
    expect(h).toContain('>admins<')
    expect(h).toContain('>ops<')
    expect(h).toContain('2 members')
    expect(h).toContain(groups[1]!.address)
    expect(h).toMatch(/<button[^>]*aria-label="New key group"/)
    expect(h).not.toContain('aria-haspopup="menu"')
  })

  test('not a chain admin: the ＋ shows, disabled with the contract\'s reason; no kind (Other contracts): no New', () => {
    const h = coll({ canInstall: false, denied: 'Only members of admins can add here.' })
    expect(h).toMatch(/<button[^>]*aria-label="New key group"[^>]*title="Only members of admins can add here."[^>]*disabled/)
    expect(coll({ canInstall: undefined })).not.toContain('New key group')
    const other = coll({ entry: groupApps([view('bench', '', 3)])[0] as Collection })
    expect(other).toContain('Other contracts')
    expect(other).not.toContain('>New ')
  })

  test('signed out: the ＋ is disabled with Sign in to add', () => {
    const h = coll({ canInstall: false, signedOut: true })
    expect(h).toContain('title="Sign in to add"')
    expect(h).toMatch(/<button[^>]*disabled/)
  })

  test('HTTP API keeps its acronym: New HTTP API', () => {
    expect(coll({ entry: groupApps([builtin('a', 'http-api', 5)])[0] as Collection })).toContain('aria-label="New HTTP API"')
  })
})

describe('Marketplace…', () => {
  test('the dialog shows the URL and the load error', () => {
    const h = html(<MarketDialog url={URL_} error="index not found" onUrl={noop} onClose={noop} />)
    expect(h).toContain(`value="${URL_}"`)
    expect(h).toContain('index not found')
  })
})

/** The onClick of the button reading `text` in `el`'s tree, calling hook-free components to expand them. */
const clickOn = (el: unknown, text: string): (() => void) | undefined => {
  if (Array.isArray(el)) { for (const x of el) { const f = clickOn(x, text); if (f) return f } return }
  if (!el || typeof el !== 'object' || !('props' in el)) return
  const e = el as { type: unknown; props: { children?: unknown; onClick?: () => void; columns?: { cell(r: unknown): unknown }[]; rows?: unknown[] } }
  if (typeof e.type === 'function') return clickOn((e.type as (p: unknown) => unknown)(e.props), text)
  if (e.type === 'button' && e.props.children === text) return e.props.onClick
  return clickOn(e.props.children, text)
}

describe('display metadata (plan 42)', () => {
  const at = (c: ContractView, meta: ContractView['meta']): ContractView => ({ ...c, meta })
  const card = (h: string, name: string) => h.split('class="card"').find((x) => x.includes(`>${name}<`)) ?? ''

  test('a single\'s card shows its label and chosen icon; a collection card keeps its kind\'s look', () => {
    const h = page({ installed: [at(builtin('keys', 'key-entries', 1), { label: 'Signing keys', icon: 'Token' }), at(builtin('admins', 'key-group', 2), { label: 'Admins team', icon: 'Escrow' })] })
    expect(h).toContain('>Signing keys<'); expect(h).not.toContain('>keys<')
    expect(card(h, 'Signing keys')).toContain(TYPES.Token.icon)
    expect(card(h, 'Key groups')).toContain(TYPES.Identity.icon)
    expect(card(h, 'Key groups')).not.toContain('Admins team')
  })

  test('the grid follows position: lower first, the rest after in Aliases order', () => {
    const h = page({ installed: [builtin('keys', 'key-entries', 1), builtin('admins', 'key-group', 2), at(view('bench', '', 3), { position: 0 })] })
    const at_ = (t: string) => h.indexOf(t)
    expect(at_('>Other contracts<')).toBeLessThan(at_('>keys<'))
    expect(at_('>keys<')).toBeLessThan(at_('>Key groups<'))
  })

  test('a collection\'s rows follow position and show labels', () => {
    const entry = groupApps([at(builtin('admins', 'key-group', 2), { label: 'Admins team' }), at(builtin('ops', 'key-group', 4), { position: 0 })])[0] as Collection
    const h = html(<CollectionView entry={entry} onBack={noop} onOpen={noop} onNew={noop} />)
    expect(h.indexOf('>ops<')).toBeLessThan(h.indexOf('>Admins team<'))
    expect(h).not.toContain('>admins<')
  })

  // Review Focus 4: renaming admins changes what's shown; links still use admins
  test('renaming admins: collection rows, breadcrumb, Controls and In key groups show the label; links open admins', () => {
    const admins = at(builtin('admins', 'key-group', 2), { label: 'Admins team' })
    const installed_ = [builtin('keys', 'key-entries', 1), admins]
    const entry = groupApps(installed_)[1] as Collection
    const opened: string[] = []
    const rows = <CollectionView entry={entry} onBack={noop} onOpen={(a) => opened.push(a)} onNew={noop} />
    expect(html(rows)).toContain('>Admins team<')
    clickOn(rows, 'Admins team')!()
    const ws = new Proxy({}, { get: () => () => new Promise(noop) }) as unknown as Workspace
    const state = { signins: 0, held: [], wallets: { list: () => [] } } as unknown as AppState
    const app = html(<Ctx.Provider value={state}><AppView ws={ws} chain={root} c={admins} installed={installed_} market={market} collection={{ title: 'Key groups', onOpen: noop }}
      onBack={noop} onOpen={noop} onChanged={noop} onInstalled={noop} onUninstalled={noop} onStudio={noop} /></Ctx.Provider>)
    expect(app).toMatch(/<button[^>]*>Key groups<\/button>\s*\/\s*<span>Admins team</)
    expect(app).toMatch(/<h2[^>]*>Admins team</)
    const controls = <Controls rows={[{ target: admins.address, alias: 'admins', action: '0x', label: 'write' }]} installed={installed_} onOpen={(a) => opened.push(a)} />
    expect(html(controls)).toMatch(/<button[^>]*>Admins team<\/button> · write/)
    clickOn(controls, 'Admins team')!()
    const entries = html(<KeyEntriesCard chain="Root" setup="ready" wallets={[]} installed={installed_} onOpenGroup={noop} onKeys={async () => []} onSetup={async () => {}}
      onRegister={async () => {}} onEdit={async () => {}} onRemove={async () => {}}
      entries={[{ key: admins.address, publicKey: '', algorithm: 'secp256k1', name: 'Laptop', walletId: '', addedAt: 0, groups: ['admins'] }]} />)
    expect(entries).toMatch(/<button[^>]*>Admins team<\/button>/)
    expect(opened).toEqual(['admins', 'admins'])
  })
})
