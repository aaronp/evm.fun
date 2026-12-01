import { describe, expect, test } from 'bun:test'
import type { Address } from 'viem'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PREDATES, type KeyEntryView, type KeyGroupView } from '@evmb/workspace'
import { EntryDetail, KeyEntriesCard } from '../src/keyentries/KeyEntriesCard'
import { entryRows, keyEntryError } from '../src/keyentries/view'
import { RegisterKeyModal } from '../src/keyentries/RegisterKeyModal'
import { keyRows } from '../src/wallets/view'

const A = '0x00000000000000000000000000000000000000aa' as Address
const entry = (o: Partial<KeyEntryView>): KeyEntryView => ({ key: A, publicKey: '', algorithm: 'secp256k1', name: 'Laptop', walletId: 'this-browser', addedAt: 0, groups: ['me'], ...o })
const label = (id: string) => ({ 'this-browser': 'This browser' } as Record<string, string>)[id] ?? id

describe('entryRows', () => {
  test('a registered wallet by its label, groups joined', () => {
    const [r] = entryRows([entry({ groups: ['me', 'ops'], addedAt: 1_700_000_000 })], label)
    expect(r).toMatchObject({ key: A, name: 'Laptop', algorithm: 'secp256k1', wallet: 'This browser', groups: 'me, ops' })
    expect(r!.added).not.toBe('')
  })
  test('an unknown wallet by its id; no wallet or groups: —', () => {
    expect(entryRows([entry({ walletId: 'zeta' })], label)[0]!.wallet).toBe('zeta')
    expect(entryRows([entry({ walletId: '', groups: [] })], label)[0]).toMatchObject({ wallet: '—', groups: '—' })
  })
})

describe('a key recorded with the removed wallet', () => {
  test('still lists, under its stored id', () => {
    expect(entryRows([entry({ walletId: 'manual' })], label)[0]!.wallet).toBe('manual')
    const groups: KeyGroupView[] = [{ name: 'me', address: A, keys: [{ key: A, algorithm: 'secp256k1', name: 'Pasted', signingUrl: 'manual', walletId: 'manual', addedAt: 0, registered: true }] }]
    expect(keyRows([{ address: A }], groups)[0]).toMatchObject({ address: A, groups: 'me' })
  })
})

describe('keyEntryError', () => {
  test('maps the contract refusals', () => {
    expect(keyEntryError(new Error('execution reverted: not allowed'))).toBe('Only admins can change key entries.')
    expect(keyEntryError(new Error('bad public key'))).toBe('That public key isn\'t for this address.')
    expect(keyEntryError(new Error('key exists'))).toBe('That key is already registered.')
  })
  test('else the error as text', () => expect(keyEntryError(new Error('no such key'))).toBe('no such key'))
})

describe('keyRows', () => {
  test('a key with no entry reads unregistered', () => {
    const groups: KeyGroupView[] = [{ name: 'me', address: A, keys: [{ key: A, algorithm: '', name: 'unregistered', signingUrl: '', walletId: '', addedAt: 0, registered: false }] }]
    expect(keyRows([{ address: A }], groups)).toEqual([{ address: A, algorithm: '—', name: 'unregistered', groups: 'me' }])
  })
})

describe('KeyEntriesCard', () => {
  const html = (o: Partial<Parameters<typeof KeyEntriesCard>[0]>) => renderToStaticMarkup(createElement(KeyEntriesCard, {
    chain: 'root', wallets: [], onKeys: async () => [], onSetup: async () => {}, onRegister: async () => {}, onEdit: async () => {}, onRemove: async () => {}, ...o,
  }))
  test('a chain without the bundle: Set up this chain for admins only, no Register key, Edit or Remove', () => {
    expect(html({ setup: 'missing', canSetup: true, entries: [] })).toContain('Set up this chain')
    const other = html({ setup: 'missing', canSetup: false, entries: [entry({})] })
    expect(other).not.toContain('Set up this chain')
    expect(other).not.toContain('Register key')
    expect(other).not.toContain('aria-label="Edit"')
    expect(other).not.toContain('>Remove<')
  })
  test('rows have no inline Edit or Remove; the selected row’s drawer has both', () => {
    const rows = html({ setup: 'ready', entries: [entry({})] })
    expect(rows).not.toContain('aria-label="Edit"'); expect(rows).not.toContain('>Remove<')
    const d = html({ setup: 'ready', entries: [entry({})], sel: A })
    expect(d).toContain('role="dialog"'); expect(d).toContain('aria-label="Edit"'); expect(d).toContain('>Remove<')
    expect(d).toMatch(/<button[^>]*>me<\/button>/)
    expect(html({ setup: 'missing', entries: [entry({})], sel: A })).not.toContain('aria-label="Edit"')
  })
  test('rows link their wallet (on this device) and their key groups', () => {
    const rows = html({ setup: 'ready', entries: [entry({})], wallets: [{ id: 'this-browser', label: 'This browser' }], onOpenGroup: () => {} })
    expect(rows).toMatch(/<a [^>]*href="\?s=wallets&amp;app=this-browser"[^>]*>This browser<\/a>/)
    expect(rows).toMatch(/<button[^>]*>me<\/button>/)
  })
  test('rows and the drawer name groups by their label (plan 42)', () => {
    const installed = [{ name: 'me', address: A, recipe: '', params: '', access: A, meta: { label: 'My keys' } }]
    expect(html({ setup: 'ready', entries: [entry({})], onOpenGroup: () => {}, installed })).toMatch(/<button[^>]*>My keys<\/button>/)
    expect(html({ setup: 'ready', entries: [entry({})], sel: A, installed })).toMatch(/<button[^>]*>My keys<\/button>/)
  })
  test('the drawer links a wallet on this device to its page; an unknown wallet stays text', () => {
    const d = html({ setup: 'ready', entries: [entry({})], sel: A, wallets: [{ id: 'this-browser', label: 'This browser' }] })
    expect(d).toContain('href="?s=wallets&amp;app=this-browser"')
    expect(d).toMatch(/<a [^>]*>This browser<\/a>/)
    expect(html({ setup: 'ready', entries: [entry({ walletId: 'zeta' })], sel: A })).not.toContain('s=wallets')
  })
  test('the Edit dialog belongs to the open entry: EntryDetail holds it, so another selection starts with none', () => {
    const d = (o: Partial<Parameters<typeof EntryDetail>[0]>) => renderToStaticMarkup(createElement(EntryDetail, {
      entry: entry({}), wallet: 'This browser', wallets: [], canChange: true, onEdit: async () => {}, onRemove: async () => {}, onSel: () => {}, onOpenGroup: () => {}, ...o }))
    expect(d({ dialog: 'edit' })).toContain('Edit key')
    expect(d({})).not.toContain('Edit key')
    const B = '0x00000000000000000000000000000000000000bb' as Address
    expect(html({ setup: 'ready', entries: [entry({}), entry({ key: B, name: 'Phone' })], sel: B })).not.toContain('Edit key')
  })
  test('ready: the table with Register key; old: why instead', () => {
    const h = html({ setup: 'ready', canSetup: true, entries: [entry({})], signers: [{ id: 'this-browser', label: 'This browser' }] })
    expect(h).toMatch(/<button[^>]*aria-label="Register key"/)
    // no wallet may write Key entries: the ＋ disabled with why; still reading: none
    expect(html({ setup: 'ready', entries: [entry({})], signers: [] })).toContain('aria-label="Register key" title="Only admins can change key entries." disabled')
    expect(html({ setup: 'ready', entries: [entry({})] })).not.toContain('aria-label="Register key"')
    expect(h).toContain('In key groups')
    expect(html({ setup: 'ready', entries: [], signedOut: true })).toContain('title="Sign in to add"')
    expect(h).not.toContain('Set up this chain')
    const old = html({ setup: 'old', entries: [entry({})] })
    expect(old).toContain(PREDATES)
    expect(old).not.toContain('In key groups')
  })
  test('a sel with no entry: a drawer with the key and Register (disabled with why when I can’t write)', () => {
    const B = '0x00000000000000000000000000000000000000bb' as Address
    const TB = [{ id: 'this-browser', label: 'This browser' }]
    const d = html({ setup: 'ready', entries: [entry({})], signers: TB, sel: B })
    expect(d).toContain('role="dialog"'); expect(d).toContain(B)
    expect(d).toMatch(/<button[^>]*>Register<\/button>/); expect(d).not.toContain('aria-label="Edit"')
    expect(html({ setup: 'ready', entries: [entry({})], signers: [], sel: B })).toMatch(/title="Only admins can change key entries."[^>]*>Register</)
    expect(html({ setup: 'ready', entries: [entry({})], signers: [], signedOut: true, sel: B })).toMatch(/title="Sign in to add"[^>]*>Register</)
    // not an address: no drawer
    expect(html({ setup: 'ready', entries: [entry({})], signers: TB, sel: 'nope' })).not.toContain('role="dialog"')
  })
  test('Register prefilled: the key pasted, or under the wallet that holds it when known', () => {
    const B = '0x00000000000000000000000000000000000000bb' as Address
    const W = [{ id: 'simple-wallet', label: 'Simple wallet' }, { id: 'this-browser', label: 'This browser' }]
    const r = (prefill: { key: Address; wallet?: string }) => renderToStaticMarkup(createElement(RegisterKeyModal, {
      chain: 'root', entries: [], wallets: W, onKeys: () => new Promise(() => {}), onRegister: async () => {}, onClose: () => {}, prefill }))
    expect(r({ key: B })).toContain(`value="${B}"`)
    const held = r({ key: B, wallet: 'this-browser' })
    expect(held).toContain('<option value="this-browser" selected="">'); expect(held).not.toContain(`value="${B}"`)
  })
})
