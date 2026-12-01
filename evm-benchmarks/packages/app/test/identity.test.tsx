import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { OLD_CHAIN, siteHash, type AccessView, type ChainRecord, type IdentityView, type SessionView, type Workspace } from '@evmb/workspace'
import { ChainDetail } from '../src/chains/ChainDetail'
import { ContactDetail } from '../src/contacts/ContactDetail'
import { AddKeyForm, pickedKey, ChainKeysCard, addable, IdentityCard, loseAccess, noKeys, ownKeyConfirm, stopsApproving } from '../src/identity/IdentityCard'
import { SessionsCard } from '../src/identity/SessionsCard'
import { approvedSites, keyActions, showsIdentity, rememberSite, siteFor, stillSelected } from '../src/identity/view'
import { SignWith, chosen } from '../src/wallets/SignWith'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const done = async () => {}
const ME = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa' as const
const PHONE = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const
const KEY = '0xcccccccccccccccccccccccccccccccccccccccc' as const
const KV = '0xdddddddddddddddddddddddddddddddddddddddd' as const
const NOW = 1_800_000_000_000
const WALLETS = [{ id: 'this-browser', label: 'This browser' }, { id: 'simple-wallet', label: 'Simple wallet' }]
const SIGNERS = [WALLETS[0]!, WALLETS[1]!]
const W = { wallets: WALLETS, onKeys: async () => [] }
const options = (h: string) => [...h.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]])
const ident = (keys = [ME, PHONE]): IdentityView => ({
  keyGroup: '0x1000000000000000000000000000000000000001', profile: '0x1000000000000000000000000000000000000002', sessions: '0x1000000000000000000000000000000000000003', on: true,
  keys: keys.map((key, i) => ({ key, algorithm: 'secp256k1', name: i ? 'Phone' : 'Laptop', signingUrl: '', walletId: '', addedAt: 0, registered: true })),
})
const session = (o: Partial<SessionView> = {}): SessionView => ({
  key: KEY, siteHash: siteHash('http://localhost:5180', KEY), expiry: NOW / 1000 + 3600, chainWrite: true,
  grants: [{ target: KV, name: 'notes', read: true, write: true }], approvedBy: ME, approvedAt: 0, revoked: false, ...o,
})
const chain = (o: Partial<ChainRecord> = {}): ChainRecord =>
  ({ id: '4b9a2c1e-7d3f-4e8a-9b0c-1d2e3f4a5b6c', name: 'Ledger', desc: '', createdAt: 0, status: 'deployed', deployedAt: 0, ...o })
const access = (me: AccessView['me'] = 'admin'): AccessView => ({ admin: ME, members: [], me })

describe('pickedKey', () => {
  test('a pasted address records wallet "", whatever the select shows; a picked key keeps its wallet', () => {
    expect(pickedKey(' 0xabc ', KEY, 'this-browser')).toEqual({ raw: '0xabc', wallet: '' })
    expect(pickedKey('', KEY, 'this-browser')).toEqual({ raw: KEY, wallet: 'this-browser' })
    expect(pickedKey('', '', undefined)).toEqual({ raw: '', wallet: undefined })
  })
})

describe('identity card', () => {
  test('no identity: the admin can set it up; a non-admin sees it disabled with the reason', () => {
    const admin = html(<IdentityCard identity={null} admin onSetup={done} />)
    expect(admin).toContain('Set up identity')
    expect(admin).not.toContain('This device’s name')
    expect(admin).not.toMatch(/<button[^>]*disabled[^>]*>Set up identity/)
    const other = html(<IdentityCard identity={null} admin={false} onSetup={done} />)
    expect(other).toMatch(/<button[^>]*disabled[^>]*>Set up identity/)
    expect(other).toContain('Only the chain’s admin can set up identity.')
  })

  test('Sign with: hidden with fewer than two wallets; else a select, the chosen one (or the first) selected', () => {
    const one = [{ id: 'this-browser', label: 'This browser' }]
    expect(html(<SignWith options={one} onChange={noop} />)).toBe('')
    expect(html(<SignWith options={[]} onChange={noop} />)).toBe('')
    const h = html(<SignWith options={SIGNERS} onChange={noop} />)
    expect(h).toContain('Sign with')
    expect(options(h)).toEqual([['this-browser', 'This browser'], ['simple-wallet', 'Simple wallet']])
    expect(h).toMatch(/<option value="this-browser" selected="">/)
    expect(html(<SignWith options={SIGNERS} value="simple-wallet" onChange={noop} />)).toMatch(/<option value="simple-wallet" selected="">/)
    // the chosen wallet while still offered, else the first; none offered: the workspace's default
    expect(chosen(SIGNERS, 'simple-wallet')).toBe('simple-wallet')
    expect(chosen(SIGNERS, 'metamask')).toBe('this-browser')
    expect(chosen(SIGNERS)).toBe('this-browser')
    expect(chosen([], 'simple-wallet')).toBeUndefined()
  })

  test('Sign with sits in the keys card’s and the sessions card’s headers, not the identity card’s', () => {
    expect(html(<IdentityCard identity={ident()} admin onSetup={done} />)).not.toContain('Sign with')
    const keys = html(<ChainKeysCard chain="root" identity={ident()} me={ME} {...W} signers={SIGNERS} onAdd={done} onRemove={done} />)
    expect(keys.indexOf('Your keys on root')).toBeLessThan(keys.indexOf('Sign with'))
    expect(keys.indexOf('Sign with')).toBeLessThan(keys.indexOf('Laptop'))
    expect(html(<ChainKeysCard chain="root" identity={ident()} me={ME} {...W} signers={SIGNERS.slice(0, 1)} onAdd={done} onRemove={done} />)).not.toContain('Sign with')
    const sessions = html(<SessionsCard sessions={[]} sites={[]} now={NOW} signers={SIGNERS} onRevoke={done} />)
    expect(sessions.indexOf('Sessions</h3>')).toBeLessThan(sessions.indexOf('Sign with'))
    expect(html(<SessionsCard sessions={[]} sites={[]} now={NOW} onRevoke={done} />)).not.toContain('Sign with')
  })

  test('an opened key group\'s heading is its label (plan 42)', () => {
    const group = { name: 'ops', address: ME, keys: [], meta: { label: 'Ops team' } }
    expect(html(<ChainKeysCard chain="Ledger" group={group} me={ME} {...W} onAdd={done} onRemove={done} />)).toContain('>Key group Ops team</h3>')
  })

  test('Add key: which wallet (this browser first), then which of its keys, or paste an address', () => {
    const h = html(<ChainKeysCard chain="Ledger" identity={ident()} me={ME} {...W} onAdd={done} onRemove={done} />)
    expect(options(h)).toEqual(WALLETS.map((w) => [w.id, w.label]))
    expect(h).toMatch(/<option value="this-browser" selected="">/)
    expect(h).toContain('Reading the wallet’s keys…')
    expect(h).toContain('or paste an address')
    const form = (o: Partial<Parameters<typeof AddKeyForm>[0]>) => html(<AddKeyForm wallets={WALLETS} wallet="simple-wallet" name="" picked="" paste="" canAdd={false}
      onName={noop} onWallet={noop} onPick={noop} onPaste={noop} onAdd={noop} {...o} />)
    // a wallet holding none: says so, still offers paste, and nothing to add yet
    const none = form({ held: { keys: [] } })
    expect(none).toContain('Simple wallet has no keys yet — create one there, or paste an address.')
    expect(noKeys('Simple wallet')).toBe('Simple wallet has no keys yet — create one there, or paste an address.')
    expect(none).toContain('or paste an address')
    expect(none).not.toContain('>Key<')
    expect(none).toMatch(/<button type="submit" disabled=""[^>]*>Add key</)
    // its keys in a select, the picked one selected
    const some = form({ held: { keys: [{ address: KEY }, { address: PHONE, label: 'Phone' }] }, picked: PHONE, name: 'Phone', canAdd: true })
    expect(options(some).slice(WALLETS.length)).toEqual([[KEY, KEY], [PHONE, 'Phone · 0xbbbb…bbbb']])
    expect(some).toMatch(new RegExp(`<option value="${PHONE}" selected="">`))
    expect(some).not.toContain('has no keys yet')
    expect(some).not.toMatch(/<button type="submit" disabled=""/)
    // keys already on the chain aren't offered (any case): its only one in `me` → the no-keys copy; one new and one existing → the new one, first
    const onChain = ident().keys
    expect(addable([{ address: ME.toLowerCase() as `0x${string}` }], onChain)).toEqual([])
    expect(form({ held: { keys: addable([{ address: ME }], onChain) } })).toContain('Simple wallet has no keys yet — create one there, or paste an address.')
    const mixed = addable([{ address: ME }, { address: KEY }], onChain)
    expect(mixed).toEqual([{ address: KEY }])
    expect(form({ held: { keys: mixed }, picked: mixed[0]!.address })).toMatch(new RegExp(`<option value="${KEY}" selected="">`))
    // a wallet that couldn't list them: its refusal
    expect(form({ held: { error: 'The wallet isn’t reachable. Is its window open?' } })).toContain('The wallet isn’t reachable. Is its window open?')
  })

  test('set up: Identity set up and the key count', () => {
    const h = html(<IdentityCard identity={ident()} admin onSetup={done} />)
    expect(h).toContain('Identity set up')
    expect(h).toContain('2 keys')
    expect(h).not.toContain('>Set up identity<')
  })

  test('a chain that predates sessions: says so, with no Set up identity; the You page\'s keys say the same', () => {
    const h = html(<IdentityCard identity="unsupported" admin onSetup={done} />)
    expect(h).toContain(OLD_CHAIN)
    expect(h).not.toContain('Set up identity<')
    expect(html(<ChainKeysCard chain="Ledger" identity="unsupported" me={ME} {...W} onAdd={done} onRemove={done} />)).toContain(OLD_CHAIN)
  })

  test('on the chain detail after Who has access, with Sessions when set up; local and root alike', () => {
    const g = globalThis as { location?: unknown }
    g.location = { origin: 'http://localhost:5174', pathname: '/' }
    const detail = (c: ChainRecord, o: object = {}) => html(<ChainDetail chain={c} me={ME} access={access()} onAccess={done} onSave={done} onDeploy={noop} onRetry={noop} {...o} />)
    const h = detail(chain(), { identity: { v: ident(), sessions: [] }, onSetupIdentity: done, onRevokeSession: done })
    expect(h.indexOf('Who has access')).toBeLessThan(h.indexOf('Identity set up'))
    expect(h.indexOf('Identity set up')).toBeLessThan(h.indexOf('No sessions yet'))
    expect(detail(chain(), { identity: { v: null }, onSetupIdentity: done })).not.toContain('Sessions')
    // a local chain: Set up identity, Who has access, no cloud message
    const local = detail(chain({ status: 'local' }), { identity: { v: null }, onSetupIdentity: done })
    expect(local).toContain('>Set up identity<')
    expect(local).toContain('Who has access')
    expect(local).not.toContain('Identity needs a cloud chain.')
    // root: Identity and Access like any chain, as its ChainAccess says
    expect(detail(chain({ id: 'root', status: 'shared' }), { identity: { v: null }, onSetupIdentity: done })).toContain('>Set up identity<')
    const root = detail(chain({ id: 'root', status: 'shared' }), { identity: { v: ident([ME, PHONE]), sessions: [] }, onSetupIdentity: done, onRevokeSession: done })
    expect(root).toContain('No sessions yet')
    expect(root).toContain('Identity set up')
    expect(root).toContain('Who has access')
    // an unfinished chain: no Identity or Who has access, even with an access view
    const unfinished = detail(chain({ status: 'unfinished', error: 'network' }), { identity: { v: null }, onSetupIdentity: done })
    expect(unfinished).not.toContain('Set up identity')
    expect(unfinished).not.toContain('Who has access')
    delete g.location
  })
})

describe('sessions card', () => {
  test('No sessions yet', () => {
    expect(html(<SessionsCard sessions={[]} sites={[]} now={NOW} onRevoke={done} />)).toContain('No sessions yet')
  })

  test('a row: the site from siteFor (else unknown site), the short key, grants by name, expiry or expired, Revoke', () => {
    const h = html(<SessionsCard sessions={[session()]} sites={['http://other:1', 'http://localhost:5180']} now={NOW} onRevoke={done} />)
    for (const t of ['http://localhost:5180', '0xcccc…cccc', 'notes (read, write)', 'until ', '>Revoke<']) expect(h).toContain(t)
    expect(h).not.toContain('expired')
    const old = html(<SessionsCard sessions={[session({ expiry: NOW / 1000 - 1, grants: [{ target: KV, read: true, write: false }] })]} sites={[]} now={NOW} onRevoke={done} />)
    for (const t of ['unknown site', 'expired', '0xdddd…dddd (read)']) expect(old).toContain(t)
    const revoked = html(<SessionsCard sessions={[session({ revoked: true })]} sites={[]} now={NOW} onRevoke={done} />)
    expect(revoked).toContain('Revoked')
    expect(revoked).not.toContain('>Revoke<')
  })

  test('siteFor matches on siteHash; sites need storage and survive its absence', () => {
    expect(siteFor(session(), ['http://localhost:5180'])).toBe('http://localhost:5180')
    expect(siteFor(session(), ['http://localhost:5181'])).toBeUndefined()
    // another key's session for the same origin isn't this site's
    expect(siteFor(session({ key: PHONE }), ['http://localhost:5180'])).toBeUndefined()
    expect(approvedSites()).toEqual([])
    rememberSite('http://x') // no localStorage here: a no-op, no throw
    const g = globalThis as { localStorage?: unknown }
    const m = new Map<string, string>()
    g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
    rememberSite('http://a'); rememberSite('http://b'); rememberSite('http://a')
    expect(approvedSites()).toEqual(['http://a', 'http://b'])
    m.set('evmb-app-sites', '{bad')
    expect(approvedSites()).toEqual([])
    delete g.localStorage
  })
})

describe('a write\'s reload', () => {
  test('applies only while the same chain and key are selected', () => {
    const a = {}, b = {}
    expect(stillSelected({ id: 'x', ws: a }, { id: 'x', ws: a })).toBe(true)
    expect(stillSelected({ id: 'x', ws: a }, { id: 'y', ws: a })).toBe(false)
    expect(stillSelected({ id: 'x', ws: a }, { id: 'x', ws: b })).toBe(false)
    expect(stillSelected({ id: 'x', ws: a }, {})).toBe(false)
  })
})

describe('your keys on a chain', () => {
  test('lists the me keys with Add key and Remove; this device is marked; one key: Remove disabled', () => {
    const h = html(<ChainKeysCard chain="Ledger" identity={ident()} me={ME} {...W} onAdd={done} onRemove={done} />)
    for (const t of ['Your keys on Ledger', 'Laptop', 'Phone', '0xAaAa…AaAa', '0xbbbb…bbbb', 'This device', '>Add key<']) expect(h).toContain(t)
    expect(h.match(/>Remove</g)?.length).toBe(2)
    const one = html(<ChainKeysCard chain="Ledger" identity={ident([ME])} me={ME} {...W} onAdd={done} onRemove={done} />)
    expect(one).toMatch(/<button[^>]*disabled[^>]*>Remove</)
  })

  test('the You page shows them; another contact doesn’t', () => {
    const contact = (id: string, kind: 'self' | 'person') => ({ id, kind, name: id, color: '#107569', source: 'manual' as const, keys: [], url: '', urlKeys: [] })
    const you = (id: string, kind: 'self' | 'person') => html(<ContactDetail contact={contact(id, kind)} contacts={[]} groups={[]} held={[ME]} onSave={done} onSaveGroup={done} onDelete={done} onFetch={done} onOpenChain={noop} onNotice={noop}
      chainKeys={<ChainKeysCard chain="Ledger" identity={ident()} me={ME} {...W} onAdd={done} onRemove={done} />} />)
    expect(you('me', 'self')).toContain('Your keys on Ledger')
    expect(you('p1', 'person')).not.toContain('Your keys on Ledger')
  })

  test('removing this device’s own key: the confirm names the chain and confirming removes it', async () => {
    expect(loseAccess('root')).toBe('This device will lose access to root. Remove its key?')
    const removed: string[] = []
    const c = ownKeyConfirm('root', ME, async (k) => { removed.push(k) })
    expect(c.intro).toBe(loseAccess('root'))
    await c.onConfirm()
    expect(removed).toEqual([ME])
    expect(ownKeyConfirm('root', ME, done, true).intro).toBe('This device will lose access to root. Remove its key?')
    expect(ownKeyConfirm('Ledger', ME, done, undefined).intro).toBe(loseAccess('Ledger'))
    expect(ownKeyConfirm('Ledger', ME, done, false).intro).toBe("This device's key will stop approving sessions on Ledger. Remove it?")
    expect(stopsApproving('Ledger')).toBe(ownKeyConfirm('Ledger', ME, done, false).intro)
  })

  test('after the removal the re-read is refused: the alert shows, no key list or Remove', () => {
    const gone = html(<ChainKeysCard chain="root" error="Your key can’t read that chain. Ask its owner to add you." me={ME} {...W} onAdd={done} onRemove={done} />)
    expect(gone).toContain('Your key can’t read that chain. Ask its owner to add you.')
    expect(gone).not.toContain('>Remove<')
    expect(gone).not.toContain('This device')
    expect(gone).not.toContain('Add key')
  })

  test('a chain\'s identity and access are shown on every chain but an unfinished one (it has none yet)', () => {
    for (const st of ['local', 'deployed', 'shared'] as const) expect(showsIdentity(st)).toBe(true)
    expect(showsIdentity('unfinished')).toBe(false)
  })

  test('not read yet, not set up; Add key and Remove whatever this browser holds (the wallet signs)', () => {
    expect(html(<ChainKeysCard chain="Ledger" me={ME} {...W} onLoad={noop} onAdd={done} onRemove={done} />)).toContain('>Show keys<')
    expect(html(<ChainKeysCard chain="Ledger" identity={null} me={ME} {...W} onAdd={done} onRemove={done} />)).toContain('Identity isn’t set up on Ledger.')
    const other = html(<ChainKeysCard chain="Ledger" identity={ident([PHONE])} me={ME} {...W} onAdd={done} onRemove={done} />)
    expect(other).toContain('0xbbbb…bbbb')
    expect(other).toContain('>Add key<')
    expect(other).toMatch(/<button[^>]*disabled[^>]*>Remove</) // the last key stays
  })
})

describe('keyActions (App’s Add key / Remove / Revoke wiring)', () => {
  test('each primes the Sign with wallet, then passes it to the workspace as signWith; Add key passes keyWallet too', async () => {
    const log: unknown[][] = []
    const ws = {
      addKey: async (...a: unknown[]) => void log.push(['addKey', ...a]),
      removeKey: async (...a: unknown[]) => void log.push(['removeKey', ...a]),
      revokeSession: async (...a: unknown[]) => void log.push(['revokeSession', ...a]),
    } as unknown as Workspace
    const change = <T,>(fn: (w: Workspace) => Promise<T>) => (log.push(['change']), fn(ws))
    const a = keyActions('root', change, (by) => void log.push(['prime', by]))
    await a.add(KEY, 'Phone', 'simple-wallet', 'this-browser')
    await a.remove(PHONE, 'simple-wallet')
    await a.revoke(KEY, 'manual')
    expect(log).toEqual([
      ['prime', 'this-browser'], ['change'], ['addKey', 'root', KEY, 'Phone', 'simple-wallet', 'this-browser'],
      ['prime', 'simple-wallet'], ['change'], ['removeKey', 'root', PHONE, 'simple-wallet'],
      ['prime', 'manual'], ['change'], ['revokeSession', 'root', KEY, 'manual'],
    ])
  })
})
