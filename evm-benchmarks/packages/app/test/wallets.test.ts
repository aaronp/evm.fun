import { describe, expect, test } from 'bun:test'
import type { Address } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { WalletError, type GrantRequest } from '@mychain/signer'
import { conformance } from '@mychain/signer/conformance'
import { afterRemove, cancelled, isSignInCopy, keyAdded, text } from '../src/state'
import type { KeyGroupView, KeyView } from '@evmb/workspace'
import { appWallets, browserWallet } from '../src/wallets/wallets'
import { keyRows, walletError } from '../src/wallets/view'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { GenerateButton } from '../src/keys/GenerateButton'
import { DeleteButton, KeysTable, WalletPage, keyCell } from '../src/wallets/WalletsPage'
import { protectionCell } from '../src/wallets/protectionCell'
import { ChangeProtection, KeyDetail, UsedOn, confirmText, groupNames, usedOnError } from '../src/wallets/KeyDetail'
import { SignInNeeded } from '@evmb/workspace'
import { NewChainModal } from '../src/chains/NewChainModal'
import { short } from '../src/theme'
import { PROTECTIONS, protectionLabel, loadProtection, saveProtection } from '../src/keys/protection'

/** A key store holding `accounts`, signing without a passphrase. */
const store = (...accounts: ReturnType<typeof privateKeyToAccount>[]) => ({
  list: async () => accounts.map((a) => a.address),
  resolve: async (a: Address) => {
    const acct = accounts.find((x) => x.address.toLowerCase() === a.toLowerCase())
    if (!acct) throw new Error('not held')
    return { withSigner: <A>(fn: (s: typeof acct) => Promise<A>) => fn(acct) }
  },
})
const request = (keys: Address[]): GrantRequest =>
  ({ chain: 'c', chainId: 31337, contract: '0x1000000000000000000000000000000000000001', functions: ['0x12345678'], purpose: 'Add a key', keys })

describe('this browser', () => {
  test('picks the first held key of the request, this browser’s own (me) first; none held: not-found', async () => {
    const a = privateKeyToAccount(generatePrivateKey()), me = privateKeyToAccount(generatePrivateKey())
    const w = browserWallet(store(a, me), undefined, () => me.address)
    expect((await w.grant(request([a.address, me.address]))).key.address).toBe(me.address)
    expect((await w.grant(request([a.address]))).key.address).toBe(a.address)
    const g = await browserWallet(store(a, me)).grant(request([me.address, a.address]))
    expect(g.key.address).toBe(me.address)
    expect(g.mode).toBe('wallet')
    const e = await w.grant(request([privateKeyToAccount(generatePrivateKey()).address])).catch((e) => e)
    expect(e).toBeInstanceOf(WalletError)
    expect(e.code).toBe('not-found')
  })

  test('reads `me` at each grant: built once, a switch of the current key signs with the new key', async () => {
    const a = privateKeyToAccount(generatePrivateKey()), b = privateKeyToAccount(generatePrivateKey())
    let me: Address = a.address
    const w = browserWallet(store(a, b), undefined, () => me)
    expect((await w.grant(request([a.address, b.address]))).key.address).toBe(a.address)
    me = b.address
    expect((await w.grant(request([a.address, b.address]))).key.address).toBe(b.address)
  })

  test('generate and import run its screens and tell onAdded; a closed screen is denied, nothing added; keys carry the label', async () => {
    const a = privateKeyToAccount(generatePrivateKey())
    const made = privateKeyToAccount(generatePrivateKey()).address, imported = privateKeyToAccount(generatePrivateKey()).address
    const added: Address[] = []
    let open = true
    const w = browserWallet(store(a), undefined, () => undefined,
      { generate: async () => (open ? made : null), import: async () => (open ? imported : null), label: async () => 'Passkey' }, (a) => added.push(a))
    expect(w.generator?.algorithms).toEqual(['secp256k1'])
    expect((await w.generator!.generate({ algorithm: 'secp256k1' })).address).toBe(made)
    expect((await w.store!.import()).address).toBe(imported)
    open = false
    expect((await w.generator!.generate({ algorithm: 'secp256k1' }).catch((e) => e)).code).toBe('denied')
    expect((await w.store!.import().catch((e) => e)).code).toBe('denied')
    expect(added).toEqual([made, imported])
    expect(await w.keys()).toEqual([{ address: a.address, label: 'Passkey' }])
  })
})

test('a generated or imported key is listed but never becomes the current key; only the first run\'s (none yet) does', async () => {
  const you = '0x00000000000000000000000000000000000000a1' as Address, made = '0x00000000000000000000000000000000000000b2' as Address
  const run = async (me?: Address) => {
    const held: Address[][] = [], used: Address[] = []
    await keyAdded(async () => [you, made], (l) => held.push(l), () => me, (a) => used.push(a))(made)
    return { held, used }
  }
  expect(await run(you)).toEqual({ held: [[you, made]], used: [] })
  expect(await run(undefined)).toEqual({ held: [[you, made]], used: [made] })
})

describe('appWallets', () => {
  const a = privateKeyToAccount(generatePrivateKey())
  const deps = { keys: store(a), me: () => undefined, simpleUrl: 'http://localhost:5181' }
  test('registers this browser and the simple wallet, by id with their labels', async () => {
    const { wallets } = appWallets(deps)
    expect(wallets.list()).toEqual([
      { id: 'this-browser', label: 'This browser' }, { id: 'simple-wallet', label: 'Simple wallet' }])
    const browser = wallets.get('this-browser')
    expect(browser.ok && await browser.wallet.keys()).toEqual([{ address: a.address }])
    expect(wallets.get('manual').ok).toBe(false)
  })

  test('what each wallet offers: this browser and the simple wallet generate secp256k1 and import', () => {
    const { wallets } = appWallets({ ...deps, local: { generate: async () => a.address, import: async () => null } })
    const offers = (id: string) => { const f = wallets.get(id); return f.ok ? [f.wallet.generator?.algorithms, !!f.wallet.store] : [] }
    expect(offers('this-browser')).toEqual([['secp256k1'], true])
    expect(offers('simple-wallet')).toEqual([['secp256k1'], true])
  })

  test('connects: the wallets primed in the click (a popup), from registration', () => {
    const { connects } = appWallets(deps)
    expect(['this-browser', 'simple-wallet', 'metamask'].map(connects)).toEqual([false, true, false])
  })

  test('prime opens the simple wallet’s popup once, in the click; this browser and unknown ids: nothing', () => {
    const g = globalThis as { window?: unknown }
    const was = g.window
    let opened = 0
    g.window = { open: () => { opened++; return null } } // blocked: the primed open rejects, handled
    try {
      const { prime } = appWallets(deps)
      prime('this-browser')
      prime('metamask')
      expect(opened).toBe(0)
      prime('simple-wallet')
      expect(opened).toBe(1)
    } finally { g.window = was }
  })
})

test('a wallet prompt closed or denied shows nothing, as a cancelled passphrase; its other refusals show', () => {
  expect(cancelled(new WalletError('denied'))).toBe(true)
  expect(cancelled(new Error('cancelled'))).toBe(true)
  expect(cancelled(new WalletError('not-found'))).toBe(false)
  expect(cancelled(new Error('denied'))).toBe(false)
})

test('a wallet refusal with only its code shows as copy; one with its own message keeps it', async () => {
  expect(text(new WalletError('not-found'))).toBe('This wallet doesn\'t hold a key this chain allows.')
  expect(text(new WalletError('out-of-scope'))).toBe('The wallet refused: that isn\'t what it was asked to sign.')
  expect(text(new WalletError('revoked'))).toBe('The wallet\'s permission was withdrawn. Try again.')
  expect(text(new WalletError('unavailable'))).toBe('The wallet isn\'t reachable. Is its window open?')
  expect(cancelled(new WalletError('denied'))).toBe(true) // shown as nothing
  expect(text(new WalletError('unavailable', 'the wallet window was blocked'))).toBe('the wallet window was blocked')
  expect(text(new Error('nonce used'))).toBe('nonce used')
  // this browser holding none of the chain's keys: the grant's refusal, as the card shows it
  const none = browserWallet({ list: async () => [], resolve: async () => { throw new Error('not held') } })
  const e = await none.grant(request([privateKeyToAccount(generatePrivateKey()).address])).catch((e) => e)
  expect(cancelled(e)).toBe(false)
  expect(text(e)).toBe('This wallet doesn\'t hold a key this chain allows.')
})

conformance('browser', async () => {
  const acct = privateKeyToAccount(generatePrivateKey())
  const w = browserWallet(store(acct), undefined, () => acct.address)
  let next: 'approve' | 'deny' = 'approve'
  return {
    held: acct.address,
    answer: (a) => { next = a },
    // this browser grants without asking (consent is the passphrase, at signing): a denial is the user's, before it
    wallet: { keys: () => w.keys(), grant: (r) => (next === 'deny' ? Promise.reject(new WalletError('denied')) : w.grant(r)) },
  }
})

describe('the Wallets section', () => {
  const A = '0x00000000000000000000000000000000000000aa', B = '0x00000000000000000000000000000000000000bb', C = '0x00000000000000000000000000000000000000cc'
  const kv = (key: string, name: string, algorithm = 'secp256k1'): KeyView =>
    ({ key: key as Address, name, algorithm, signingUrl: '', walletId: 'this-browser', addedAt: 0, registered: true })
  const group = (name: string, ...keys: KeyView[]): KeyGroupView => ({ name, address: C, keys })
  const groups = [group('me', kv(A, 'laptop')), group('team', kv(B.toUpperCase().replace('0X', '0x'), 'desk'), kv(A, 'laptop (team)', 'p256'))]

  test('a key: name and algorithm from the first group listing it, then every group listing it', () => {
    expect(keyRows([{ address: A }, { address: B }], groups)).toEqual([
      { address: A, algorithm: 'secp256k1', name: 'laptop', groups: 'me, team' },
      { address: B, algorithm: 'secp256k1', name: 'desk', groups: 'team' },
    ])
  })

  test('a key in no group on the chain: its address and —; no chain read: blanks', () => {
    expect(keyRows([{ address: C }], groups)).toEqual([{ address: C, algorithm: '—', name: '—', groups: '—' }])
    expect(keyRows([{ address: A }], undefined)).toEqual([{ address: A, algorithm: '', name: '', groups: '' }])
    expect(keyRows([], groups)).toEqual([])
  })

  test('a key’s label (its protection) rides along in its own column; the key has a copy button', () => {
    expect(keyRows([{ address: A, label: 'Passkey' }], undefined)).toEqual([{ address: A, label: 'Passkey', algorithm: '', name: '', groups: '' }])
    expect(keyRows([{ address: C, label: 'No protection' }], groups)[0]!.label).toBe('No protection')
    const row = { address: A, label: 'Passphrase', algorithm: '', name: '', groups: '' }
    const k = renderToStaticMarkup(keyCell(row))
    expect(k).toContain('0x0000…00aa')
    expect(k).toContain(`aria-label="Copy ${A}"`)
    expect(k).not.toContain('Passphrase')
    expect(renderToStaticMarkup(protectionCell(row))).toMatch(/(<svg.*<\/svg>)?Passphrase/)
    expect(renderToStaticMarkup(protectionCell({ ...row, label: undefined }))).toBe('')
  })

  test('protection: the radio’s choices, and each mechanism’s label', () => {
    expect(PROTECTIONS).toEqual([{ id: 'passkey-prf', label: 'Passkey' }, { id: 'passphrase', label: 'Passphrase' }, { id: 'none', label: 'No protection' }])
    expect(['passkey-prf', 'passphrase', 'none', undefined].map((m) => protectionLabel(m as never))).toEqual(['Passkey', 'Passphrase', 'No protection', undefined])
  })

  test('a generate or import refusal as copy', () => {
    expect(walletError(new WalletError('denied'), 'Simple wallet')).toBe('Cancelled.')
    expect(walletError(new Error('cancelled'), 'This browser')).toBe('Cancelled.') // the passphrase prompt
    expect(walletError(new WalletError('unavailable'), 'Simple wallet')).toBe('Simple wallet can\'t do that.')
    expect(walletError(new WalletError('unavailable', 'this wallet does not import keys'), 'Simple wallet')).toBe('Simple wallet can\'t do that.')
    expect(walletError(new WalletError('unavailable', 'the wallet window closed'), 'Simple wallet')).toBe('The Simple wallet window closed.')
    expect(walletError(new WalletError('unavailable', 'the wallet window was blocked'), 'Simple wallet')).toBe('the wallet window was blocked')
    expect(walletError(new WalletError('unavailable', 'the wallet failed'), 'Simple wallet')).toBe('the wallet failed')
    expect(walletError(new WalletError('revoked'), 'Simple wallet')).toBe(text(new WalletError('revoked')))
    expect(walletError(new Error('disk full'), 'This browser')).toBe('disk full')
  })

  test('a wallet page offers Generate and Import only where the wallet does, and a popup wallet Connect before either', () => {
    const page = (wallet: object, connects = false) => renderToStaticMarkup(createElement(WalletPage, { id: 'w', label: 'W', wallet: { keys: async () => [], grant: async () => { throw new Error() }, ...wallet }, connects, prime: () => {} }))
    const both = { generator: { algorithms: ['secp256k1'], generate: async () => ({ address: A }) }, store: { import: async () => ({ address: A }) } }
    const neither = page({})
    expect(neither).not.toContain('>Generate<')
    expect(neither).not.toContain('>Import…<')
    expect(neither).not.toContain('>Connect<')
    const offers = page(both)
    expect(offers).toContain('>Generate<')
    expect(offers).toContain('>Import…<')
    const popup = page(both, true)
    expect(popup).toContain('>Connect<')
    expect(popup).not.toContain('>Generate<')
    expect(popup).not.toContain('>Import…<')
  })
})

describe('remembered protection', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const put = (v: unknown) => Object.defineProperty(globalThis, 'localStorage', { value: v, configurable: true })
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  const memory = (init: Record<string, string> = {}) => ({ getItem: (k: string) => init[k] ?? null, setItem: (k: string, v: string) => { init[k] = v } })
  const restore = () => (real ? Object.defineProperty(globalThis, 'localStorage', real) : delete (globalThis as { localStorage?: unknown }).localStorage)

  test('loadProtection: Passphrase by default, a stored valid choice, Passphrase for junk or a throwing store', () => {
    try {
      put(memory()); expect(loadProtection()).toBe('passphrase')
      put(memory({ 'protect-with': 'none' })); expect(loadProtection()).toBe('none')
      put(memory({ 'protect-with': 'passkey-prf' })); expect(loadProtection()).toBe('passkey-prf')
      put(memory({ 'protect-with': 'bogus' })); expect(loadProtection()).toBe('passphrase')
      put(throwing); expect(loadProtection()).toBe('passphrase')
    } finally { restore() }
  })

  test('saveProtection remembers the choice and never throws', () => {
    try {
      const m: Record<string, string> = {}
      put(memory(m)); saveProtection('none'); expect(m['protect-with']).toBe('none')
      put(throwing); expect(() => saveProtection('none')).not.toThrow()
    } finally { restore() }
  })
})

describe('Generate split button and algorithm label', () => {
  const html = (e: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(e)
  test('split button: main Generate with the shown protection icon, a menu button with aria-haspopup, menu closed', () => {
    const h = html(createElement(GenerateButton, { value: 'none', onChange() {}, onGenerate() {}, busy: false }))
    expect(h).toContain('Generate')
    expect(h).toContain('aria-haspopup="menu"')
    expect(h).toContain('aria-expanded="false"')
    expect(h).not.toContain('role="menu"')
  })
  test('one algorithm is a label, not a dropdown; protection given shows the split button, else a plain Generate', () => {
    const w = { keys: async () => [], grant: async () => { throw new Error('x') }, generator: { algorithms: ['secp256k1'], generate: async () => ({ address: '0x' }) } } as never
    const base = { id: 'w', label: 'W', wallet: w, connects: false, prime() {} }
    const plain = html(createElement(WalletPage, base))
    expect(plain).not.toContain('<select')
    expect(plain).toContain('secp256k1')
    expect(plain).not.toContain('aria-haspopup')
    expect(html(createElement(WalletPage, { ...base, protection: { value: 'passphrase', onChange() {} } }))).toContain('aria-haspopup="menu"')
  })
})

describe('delete a key', () => {
  const A = '0x00000000000000000000000000000000000000a1' as Address, B = '0x00000000000000000000000000000000000000b2' as Address
  const grp = { name: 'admins', address: A, keys: [{ key: A, name: 'k', algorithm: 'secp256k1' }] } as unknown as KeyGroupView
  const detail = (o: object = {}) => renderToStaticMarkup(createElement(KeyDetail, { row: { address: A, label: 'Passphrase', algorithm: '', name: '', groups: '' }, groups: [grp], chain: 'dev', canDelete: true, onDelete: async () => {}, onClose() {}, ...o }))
  test('the drawer: full address with copy, protection, key groups, Delete key', () => {
    const h = detail()
    expect(h).toContain(A)
    expect(h).toContain('aria-label="Copy address"')
    expect(h).toContain('Passphrase')
    expect(h).toContain('In key groups (dev)')
    expect(h).toContain('admins')
    expect(h).toContain('Delete key')
    expect(h).not.toContain('disabled')
  })
  test('the last key: Delete key disabled with its reason', () => {
    const h = detail({ canDelete: false })
    expect(h).toContain('disabled')
    expect(h).toContain('This browser needs at least one key.')
  })
  test('the confirm copy, with and without key groups', () => {
    const base = `Delete ${short(A)}? This browser forgets it for good — it can't be recovered, and anything only this key can sign for (for example a chain where it's the only admin) stops working.`
    expect(confirmText(A, [], 'dev')).toBe(base)
    expect(confirmText(A, ['admins', 'ops'], 'dev')).toBe(`${base} It's in admins, ops on dev.`)
    expect(groupNames([grp], A.toUpperCase().replace('0X', '0x'))).toEqual(['admins'])
    expect(groupNames([grp], B)).toEqual([])
    // plan 42: by label, in the drawer and the Keys table
    expect(groupNames([{ ...grp, meta: { label: 'Admins team' } }], A)).toEqual(['Admins team'])
    expect(keyRows([{ address: A } as never], [{ ...grp, meta: { label: 'Admins team' } }])[0]!.groups).toBe('Admins team')
  })
  test('the row button: full-address label, Delete key title; disabled with the reason for the last key', () => {
    const on = renderToStaticMarkup(createElement(DeleteButton, { address: A, last: false, onClick() {} }))
    expect(on).toContain(`aria-label="Delete ${A}"`)
    expect(on).toContain('title="Delete key"')
    expect(on).not.toContain('disabled')
    const off = renderToStaticMarkup(createElement(DeleteButton, { address: A, last: true, onClick() {} }))
    expect(off).toContain('title="This browser needs at least one key."')
    expect(off).toContain('disabled')
  })
  test('the keys table: a column per chain (header links to the chain), each cell the entry name or not registered, linked to Key entries', () => {
    const use = (chain: string, name: string, entry?: string) => ({ chain, name, groups: [], ...(entry ? { entry: { name: entry, walletId: 'this-browser' } } : {}) })
    const h = renderToStaticMarkup(createElement(KeysTable, { rows: [{ address: A, label: '', algorithm: '', name: '', groups: '' }, { address: B, label: '', algorithm: '', name: '', groups: '' }], label: 'W', withGroups: false,
      uses: { [A.toLowerCase()]: [use('c1', 'default', 'My laptop')], [B.toLowerCase()]: [use('c1', 'default')] } }))
    expect(h).toMatch(/<a [^>]*href="\?s=chains&amp;on=c1"[^>]*>default<\/a>/)
    expect(h).toMatch(new RegExp(`href="\\?s=contracts&amp;on=c1&amp;app=keys&amp;sel=${A.toLowerCase()}"[^>]*>My laptop</a>`))
    expect(h).toContain('not registered')
    expect(h).not.toContain('Key entry')
    expect(renderToStaticMarkup(createElement(KeysTable, { rows: [], label: 'W', withGroups: false }))).not.toContain('s=chains')
  })
  test('the keys table: a delete button per row (full address) with onAsk; none without; disabled for the only key', () => {
    const row = (address: Address) => ({ address, label: 'Passphrase', algorithm: '', name: '', groups: '' })
    const table = (rows: ReturnType<typeof row>[], o: object = {}) => renderToStaticMarkup(createElement(KeysTable, { rows, label: 'W', withGroups: false, ...o }))
    const two = table([row(A), row(B)], { onOpen() {}, onAsk() {} })
    expect(two).toContain(`aria-label="Delete ${A}"`)
    expect(two).toContain(`aria-label="Delete ${B}"`)
    expect(two).not.toContain('disabled')
    const one = table([row(A)], { onOpen() {}, onAsk() {} })
    expect(one).toContain(`aria-label="Delete ${A}"`)
    expect(one).toContain('title="This browser needs at least one key."')
    expect(one).toMatch(/<button[^>]*disabled/)
    expect(table([row(A), row(B)])).not.toContain('aria-label="Delete')
  })
  test('afterRemove: the current key stays unless removed, then the first remaining key', () => {
    expect(afterRemove([A, B], A, B)).toBe(A)
    expect(afterRemove([A, B], A, A)).toBe(B)
    expect(afterRemove([B], A, A)).toBe(B)
    expect(afterRemove([A, B], B, A.toLowerCase() as Address)).toBe(B)
    expect(afterRemove([], A, A)).toBeUndefined()
  })
})

describe('rename a wallet (kept on this device)', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const put = (v: unknown) => Object.defineProperty(globalThis, 'localStorage', { value: v, configurable: true })
  const memory = (init: Record<string, string> = {}) => ({ getItem: (k: string) => init[k] ?? null, setItem: (k: string, v: string) => { init[k] = v } })
  const restore = () => (real ? Object.defineProperty(globalThis, 'localStorage', real) : delete (globalThis as { localStorage?: unknown }).localStorage)
  const deps = { keys: store(privateKeyToAccount(generatePrivateKey())), me: () => undefined, simpleUrl: 'http://localhost:5181' }

  test('rename updates the label in place, survives a reload (re-registration), and New chain names the key after it', () => {
    try {
      put(memory())
      const a = appWallets(deps)
      a.rename('this-browser', '  Laptop ')
      expect(a.wallets.list()).toEqual([{ id: 'this-browser', label: 'Laptop' }, { id: 'simple-wallet', label: 'Simple wallet' }])
      expect(a.wallets.get('this-browser').ok).toBe(true)
      const reloaded = appWallets(deps)
      expect(reloaded.wallets.list()[0]).toEqual({ id: 'this-browser', label: 'Laptop' })
      const h = renderToStaticMarkup(createElement(NewChainModal, { chains: [], wallets: reloaded.wallets.list(), onKeys: async () => [], onClose() {} }))
      expect(h).toContain('value="Laptop"')
      reloaded.rename('this-browser', ' ')
      expect(appWallets(deps).wallets.list()[0]).toEqual({ id: 'this-browser', label: 'This browser' })
    } finally { restore() }
  })

  test('a throwing or junk store: the built-in labels; rename still applies for the session and never throws', () => {
    try {
      put({ getItem: () => '{not json', setItem() {} })
      expect(appWallets(deps).wallets.list()[0]!.label).toBe('This browser')
      put({ getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } })
      const a = appWallets(deps)
      expect(a.wallets.list()[0]!.label).toBe('This browser')
      expect(() => a.rename('simple-wallet', 'Phone')).not.toThrow()
      expect(a.wallets.list()[1]).toEqual({ id: 'simple-wallet', label: 'Phone' })
    } finally { restore() }
  })

  test('a wallet page with onRename offers the pencil', () => {
    const w = { keys: async () => [], grant: async () => { throw new Error('x') } } as never
    const base = { id: 'w', label: 'W', wallet: w, connects: false, prime() {} }
    expect(renderToStaticMarkup(createElement(WalletPage, base))).not.toContain('aria-label="Rename"')
    expect(renderToStaticMarkup(createElement(WalletPage, { ...base, onRename() {} }))).toContain('aria-label="Rename"')
  })
})

describe('a key drawer: Used on and Change protection', () => {
  const A = '0x00000000000000000000000000000000000000A1' as Address, G = '0x00000000000000000000000000000000000000c3' as Address
  test('Used on: a row per chain, the entry or "not registered" linked to the Key entry (sel), each group linked', () => {
    const h = renderToStaticMarkup(createElement(UsedOn, { address: A, uses: [
      { chain: 'c1', name: 'Dev', entry: { name: 'Laptop key', walletId: 'this-browser' }, groups: [{ name: 'admins', address: G }, { name: 'ops', address: A }] },
      { chain: 'c2', name: 'Prod', groups: [{ name: 'admins', address: G }] },
    ] }))
    expect(h).toContain('Used on')
    expect(h).toContain('Dev')
    expect(h).toContain(`href="?s=contracts&amp;on=c1&amp;app=keys&amp;sel=${A.toLowerCase()}"`)
    expect(h).toContain('Laptop key')
    expect(h).toContain('href="?s=contracts&amp;on=c1&amp;app=key-group&amp;item=admins"')
    expect(h).toContain('href="?s=contracts&amp;on=c1&amp;app=key-group&amp;item=ops"')
    expect(h).toContain(`href="?s=contracts&amp;on=c2&amp;app=keys&amp;sel=${A.toLowerCase()}"`)
    expect(h).toContain('not registered')
    expect(h).toContain('href="?s=contracts&amp;on=c2&amp;app=key-group&amp;item=admins"')
  })
  test('Used on: a group by its label (plan 42), linked by its alias', () => {
    const h = renderToStaticMarkup(createElement(UsedOn, { address: A, uses: [{ chain: 'c1', name: 'Dev', groups: [{ name: 'admins', label: 'Admins team', address: G }] }] }))
    expect(h).toMatch(/href="\?s=contracts&amp;on=c1&amp;app=key-group&amp;item=admins"[^>]*>Admins team</)
  })
  test('Used on: empty copy; reading; an error', () => {
    expect(renderToStaticMarkup(createElement(UsedOn, { address: A, uses: [] }))).toContain('Not used on any chain yet.')
    expect(renderToStaticMarkup(createElement(UsedOn, { address: A }))).toContain('Reading')
    expect(renderToStaticMarkup(createElement(UsedOn, { address: A, error: 'boom' }))).toContain('boom')
  })
  test('Used on while signed out says to sign in (with a Sign in copy), not "used nowhere"', () => {
    expect(usedOnError(new SignInNeeded())).toBe('Sign in to read where this key is used.')
    expect(isSignInCopy(usedOnError(new SignInNeeded()))).toBe(true)
    expect(usedOnError(new Error('boom'))).toBe('boom')
  })
  test('Change ▾ lists the three protections, the current one ticked; the drawer shows it with onReprotect', () => {
    const h = renderToStaticMarkup(createElement(ChangeProtection, { value: 'none', busy: false, onPick() {}, open: true }))
    expect(h).toContain('Change ▾')
    for (const l of ['Passkey', 'Passphrase', 'No protection']) expect(h).toContain(`>${l}<`)
    expect(h).toContain('role="menu"')
    const row = { address: A, label: 'Passphrase', algorithm: '', name: '', groups: '' }
    const d = (o: object) => renderToStaticMarkup(createElement(KeyDetail, { row, canDelete: true, onDelete: async () => {}, onClose() {}, ...o }))
    expect(d({ onReprotect: async () => {} })).toContain('Change ▾')
    expect(d({})).not.toContain('Change ▾')
  })
})
