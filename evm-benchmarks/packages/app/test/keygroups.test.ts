import { createElement } from 'react'
import { describe, expect, test } from 'bun:test'
import { PREDATES, type KeyGroupView, type KeyView } from '@evmb/workspace'
import { keyGroupError, walletMix, walletRows } from '../src/keygroups/view'
import { losesAccess, rereadIdent } from '../src/identity/view'

const LABELS = [{ id: 'this-browser', label: 'This browser' }, { id: 'simple-wallet', label: 'Simple wallet' }]
const key = (n: number, walletId: string): KeyView => ({ key: `0x${String(n).repeat(40)}` as KeyView['key'], algorithm: 'secp256k1', name: `k${n}`, signingUrl: walletId, walletId, addedAt: 0, registered: true })
// '' is the app's default wallet
const walletOf = (k: KeyView) => k.walletId || 'this-browser'
const group = (name: string, keys: KeyView[]): KeyGroupView => ({ name, address: '0x1000000000000000000000000000000000000001', keys })

describe('walletMix', () => {
  test('counts by wallet in registration order, unregistered ids last by id', () => {
    const keys = [key(1, 'simple-wallet'), key(2, 'zeta'), key(3, ''), key(4, 'simple-wallet'), key(5, 'alpha')]
    expect(walletMix(keys, walletOf, LABELS)).toBe('This browser ×1 · Simple wallet ×2 · alpha ×1 · zeta ×1')
  })
  test('no keys: empty', () => expect(walletMix([], walletOf, LABELS)).toBe(''))
})

describe('walletRows', () => {
  test("counts this chain's keys per wallet across all groups, each key once", () => {
    const groups = [group('me', [key(1, ''), key(2, 'simple-wallet')]), group('ops', [key(2, 'simple-wallet'), key(3, 'simple-wallet')])]
    expect(walletRows(LABELS, groups, walletOf)).toEqual([
      { id: 'this-browser', label: 'This browser', onChain: 1 },
      { id: 'simple-wallet', label: 'Simple wallet', onChain: 2 },
    ])
  })
  test('groups not read yet: no counts', () => {
    expect(walletRows(LABELS, undefined, walletOf).map((r) => r.onChain)).toEqual([undefined, undefined])
  })
})

describe('keyGroupError', () => {
  test('maps last key', () => {
    expect(keyGroupError(new Error('last key'))).toBe('A key group needs at least one key.')
    expect(keyGroupError(new Error('execution reverted: last key'))).toBe('A key group needs at least one key.')
  })
  test('else the error as text', () => expect(keyGroupError(new Error('name taken'))).toBe('name taken'))
})

describe('losesAccess', () => {
  const ME = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa' as const
  const MEG = '0x1000000000000000000000000000000000000001' as const
  const OPS = '0x1000000000000000000000000000000000000002' as const
  test("this device's key from me (default or by address, any case): re-read access", () => {
    expect(losesAccess(ME.toLowerCase() as typeof ME, ME)).toBe(true)
    expect(losesAccess(ME, ME, MEG, MEG)).toBe(true)
  })
  test("another key, or this device's key from another group: not", () => {
    expect(losesAccess('0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', ME, MEG, MEG)).toBe(false)
    expect(losesAccess(ME, ME, OPS, MEG)).toBe(false)
  })
})

describe('rereadIdent', () => {
  const W = {}, V = { on: false }, G = [{ name: 'me' }]
  const x = { id: 'c', ws: W, v: V, groups: G, signers: [], error: 'e' }
  test('re-reading the shown chain keeps its identity and groups (their cards stay mounted)', () =>
    expect(rereadIdent(x, 'c', W)).toEqual({ id: 'c', ws: W, v: V, groups: G }))
  test('another chain or key starts empty', () => {
    expect(rereadIdent(x, 'd', W)).toEqual({ id: 'd', ws: W })
    expect(rereadIdent(x, 'c', {})).toEqual({ id: 'c', ws: {} })
    expect(rereadIdent(undefined, 'c', W)).toEqual({ id: 'c', ws: W })
  })
})

describe('Key group app', () => {
  const html = (el: Parameters<typeof import('react-dom/server').renderToString>[0]) => require('react-dom/server').renderToString(el).replaceAll('<!-- -->', '') as string
  const K1 = key(1, 'this-browser'), K2 = { ...key(2, ''), registered: false }
  const g = group('ops', [K1, K2])
  const PUB = '0x04' + 'ab'.repeat(64)
  const entries = [{ key: K1.key, publicKey: PUB as `0x${string}`, algorithm: 'secp256k1', name: 'k1', walletId: 'this-browser', addedAt: 0, groups: ['me', 'ops'] }]
  const members = async (o: Record<string, unknown> = {}) => {
    const { KeyGroupMembers } = await import('../src/keygroups/KeyGroupView')
    return html(createElement(KeyGroupMembers, { chain: 'root', chainId: 'c1', group: g, entries, wallets: LABELS, signers: LABELS, walletLabel: (k: KeyView) => k.walletId || '—',
      onKeys: async () => [], onAdd: async () => {}, onRemove: async () => {}, onEdit: async () => {}, onSel: () => {}, onOpenGroup: () => {}, onEditEntry: () => {}, ...o }))
  }
  test('the kind has a View; members as a table (Name, Key, Wallet, Added), unregistered muted, ＋ Add key, no Remove group', async () => {
    const { kinds } = await import('../src/apps/kinds')
    expect(kinds().find((k) => k.id === 'key-group')?.View).toBeDefined()
    const h = await members()
    for (const t of ['Name', 'Key', 'Wallet', 'Added']) expect(h).toContain(`>${t}</th>`)
    expect(h).toMatch(/<button[^>]*aria-label="Add key"/)
    expect(h).not.toContain('Remove group')
    expect(h).not.toContain('role="dialog"')
    expect(h).toMatch(/color:#475467[^>]*>k2</); expect(h).toMatch(/font-weight:600[^>]*>k1</)
  })
  test('＋: disabled Sign in to add while signed out; not a member: disabled with why; still reading: absent', async () => {
    expect(await members({ signers: [], signedOut: true })).toContain('title="Sign in to add"')
    expect(await members({ signers: [], group: group('admins', [K1]) })).toMatch(/aria-label="Add key" title="Only members of admins can change it." disabled/)
    expect(await members({ signers: undefined })).not.toContain('aria-label="Add key"')
  })
  test('sel opens the drawer: full address and copy, public key, groups as links, Remove from group; Edit name only when allowed', async () => {
    const h = await members({ sel: K1.key.toLowerCase(), canEditName: true })
    expect(h).toContain('role="dialog"'); expect(h).toContain(K1.key); expect(h).toContain(PUB)
    expect(h).toMatch(/aria-label="Copy address"/); expect(h).toMatch(/aria-label="Copy public key"/)
    expect(h).toMatch(/<button[^>]*>me<\/button>/); expect(h).toMatch(/<button[^>]*>ops<\/button>/)
    expect(h).toContain('>Remove from group<'); expect(h).toContain('>Edit name<')
    expect(await members({ sel: K1.key.toLowerCase() })).not.toContain('>Edit name<')
    // an unregistered key: no public key, no Edit name
    const u = await members({ sel: K2.key.toLowerCase(), canEditName: true })
    expect(u).not.toContain('Copy public key'); expect(u).not.toContain('>Edit name<')
  })
  test('key-bound dialogs live in MemberDetail (keyed by the key), so another selection starts with none', async () => {
    const { MemberDetail } = await import('../src/keygroups/KeyGroupView')
    const ME = K1.key
    const d = (o: Record<string, unknown>) => html(createElement(MemberDetail, { chain: 'root', group: group('me', [K1, K2]), k: K1, entry: entries[0], me: ME, wallet: 'This browser', wallets: LABELS,
      canEditName: true, onRemove: async () => {}, onEdit: async () => {}, onSel: () => {}, onOpenGroup: () => {}, ...o }))
    expect(d({ dialog: 'confirm' })).toContain('Remove this device’s key?')
    expect(d({ dialog: 'edit' })).toContain('Edit key')
    expect(d({})).not.toContain('Remove this device’s key?')
    expect(await members({ sel: K2.key.toLowerCase(), me: ME })).not.toContain('Remove this device’s key?')
  })
  test('KeyGroupBody states', async () => {
    const { renderToString } = await import('react-dom/server')
    const { KeyGroupBody } = await import('../src/keygroups/KeyGroupView')
    const body = (error?: string, grp?: typeof g) => renderToString(createElement(KeyGroupBody, { group: grp, error }, 'MEMBERS')).replaceAll('<!-- -->', '')
    expect(body()).toContain('Reading'); expect(body()).not.toContain('MEMBERS')
    expect(body('boom')).toContain('boom'); expect(body('boom')).not.toContain('MEMBERS')
    expect(body('boom', g)).toMatch(/boom.*MEMBERS/)
    expect(body(PREDATES)).toContain(PREDATES)
  })
  test('each member row links Edit entry to the Key entries app with that key as sel (lowercase); so does its drawer', async () => {
    const h = await members()
    for (const k of [K1, K2]) expect(h).toContain(`href="?s=contracts&amp;on=c1&amp;app=keys&amp;sel=${k.key.toLowerCase()}"`)
    expect(h.match(/>Edit entry<\/a>/g)?.length).toBe(2)
    const d = await members({ sel: K2.key.toLowerCase() })
    expect(d.match(/>Edit entry<\/a>/g)?.length).toBe(3)
  })
  test('each member row links its key to its Key entry, and its wallet (on this device) to the wallet page', async () => {
    const h = await members({ walletId: (k: KeyView) => (k.walletId === 'this-browser' ? 'this-browser' : undefined) })
    expect(h.match(new RegExp(`href="\\?s=contracts&amp;on=c1&amp;app=keys&amp;sel=${K1.key.toLowerCase()}"`, 'g'))?.length).toBe(2)
    expect(h).toMatch(/<a [^>]*href="\?s=wallets&amp;app=this-browser"[^>]*>this-browser<\/a>/)
  })
  test('the heading and the drawer name groups by their label (plan 42)', async () => {
    const ops = { name: 'ops', address: g.address, recipe: '', params: '', access: g.address, meta: { label: 'Ops team' } }
    expect(await members({ sel: K1.key.toLowerCase(), installed: [ops] })).toMatch(/<button[^>]*>Ops team<\/button>/)
    expect(await members({ installed: [ops] })).toContain('>Key group Ops team<')
  })
  test('the chain page\'s Key groups card names each group by its label (plan 42)', async () => {
    const { KeyGroupsCard } = await import('../src/keygroups/KeyGroupsCard')
    const h = html(createElement(KeyGroupsCard, { chain: 'root', groups: [{ ...group('ops', [K1]), meta: { label: 'Ops team' } }], wallets: LABELS, walletOf, onKeys: async () => [],
      signersOf: async () => [], onCreate: async () => {}, onAdd: async () => {}, onRemove: async () => {}, onRemoveGroup: async () => {} }))
    expect(h).toMatch(/<button[^>]*>Ops team<\/button>/)
  })
  test('Controls: a contract by its alias (a link to its app) and action; the chain-wide rule as all contracts; empty copy', async () => {
    const { Controls } = await import('../src/keygroups/KeyGroupView')
    const W = '0x' as `0x${string}`
    const rows = [
      { target: '0x0000000000000000000000000000000000000000' as const, alias: 'all contracts', action: W, label: 'write' },
      { target: '0x00000000000000000000000000000000000000aa' as const, alias: 'keys', action: W, label: 'register' },
      { target: '0x00000000000000000000000000000000000000bb' as const, action: W, label: 'write' },
    ]
    const c = (o: Record<string, unknown>) => html(createElement(Controls, { onOpen: () => {}, ...o }))
    const h = c({ rows })
    expect(h).toContain('>Controls<')
    expect(h).toContain('all contracts · write'); expect(h).not.toMatch(/<button[^>]*>all contracts/)
    expect(h).toMatch(/<button[^>]*>keys<\/button> · register/)
    expect(h).toMatch(/>0x0000…00bb<\/span> · write/)
    expect(c({ rows: [] })).toContain('This group doesn’t control any contracts.')
    expect(c({})).toContain('Reading…')
    expect(c({ error: 'boom' })).toContain('boom')
    // a Policy from before plan 49 (no rulesFor): the predates copy, muted, the same on every chain
    const { controlsError, CONTROLS_PREDATE } = await import('../src/keygroups/KeyGroupView')
    expect(controlsError(new Error('execution reverted'), 'root')).toBe(CONTROLS_PREDATE)
    expect(CONTROLS_PREDATE).toBe('This chain’s policy predates key group links; create a new chain.')
    expect(controlsError(new Error('network down'), 'root')).toBe('network down')
    expect(c({ error: CONTROLS_PREDATE })).not.toContain('role="alert"')
  })
})
