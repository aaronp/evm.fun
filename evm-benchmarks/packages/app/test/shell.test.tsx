import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { Shell } from '../src/App'
import { TYPES } from '../src/contracts/view'
import { AppBar } from '../src/shell/AppBar'
import { navPins } from '../src/shell/Nav'
import type { ContractView } from '@evmb/workspace'
import { ProfileMenu, type ProfileProps } from '../src/shell/ProfileMenu'
import { ImportKeyDialog, NOT_A_KEY, checkPrivateKey } from '../src/keys/ImportKeyDialog'
import { FIRST_RUN, MISMATCH, UnlockDialog, confirmError } from '../src/keys/UnlockDialog'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const me = '0x1234567890abcdef1234567890abcdef12345678' as const
const other = '0xaBcDef0000000000000000000000000000009999' as const
const noop = () => {}
const profile = (o: Partial<ProfileProps> = {}): ProfileProps =>
  ({ open: false, me, keys: [{ wallet: 'this-browser', label: 'This browser', key: me }], onToggle: noop, onChoose: noop, onLock: noop, ...o })
const shell = () => html(
  <Shell navOpen onToggleNav={noop} section="chains" onSection={noop} chainCount={2} profile={profile()} workerUrl="http://127.0.0.1:8799" />,
)

describe('shell', () => {
  test('shell renders the app name, nav and profile button', () => {
    const h = shell()
    expect(h).toContain('Chain workspace')
    expect(h).toContain('aria-label="Primary"')
    expect(h).toContain('aria-label="Chains"')
    expect(h).toContain('aria-label="Wallets"')
    expect(h).toContain('aria-label="Profile menu"')
    expect(h).toContain(me) // footer
    expect(h).not.toContain('Onboarding') // a contract on root, not a nav item
  })

  test('profile menu: the Current key, the other keys in every wallet to use, unread popup wallets, and Lock; keys are generated and imported in Wallets', () => {
    expect(html(<ProfileMenu {...profile()} />)).not.toContain('role="menu"')
    const keys = [{ wallet: 'this-browser', label: 'This browser', key: me }, { wallet: 'simple-wallet', label: 'Simple wallet', key: other }]
    const h = html(<ProfileMenu {...profile({ open: true, meWallet: 'this-browser', meLabel: 'This browser', keys, unread: [{ id: 'other', label: 'Other' }], onRead: noop })} />)
    const items = [...h.matchAll(/role="menuitem"[^>]*>([^<]*)</g)].map((m) => m[1])
    expect(items).toEqual(['Use 0xaBcD…9999 · Simple wallet', 'Keys in Other…', 'Lock'])
    expect(h).toContain('Current key')
    expect(h).toContain('0x1234…5678 · This browser')
    expect(h).not.toContain('>You<')
  })

  test('profile menu: the current key is left out by wallet and address; signed out it can be chosen again', () => {
    const keys = [{ wallet: 'this-browser', label: 'This browser', key: me }, { wallet: 'simple-wallet', label: 'Simple wallet', key: me }]
    const items = (o: Partial<ProfileProps>) => [...html(<ProfileMenu {...profile({ open: true, keys, meWallet: 'this-browser', ...o })} />).matchAll(/role="menuitem"[^>]*>([^<]*)</g)].map((m) => m[1])
    expect(items({})).toEqual(['Use 0x1234…5678 · Simple wallet', 'Lock'])
    expect(items({ signedIn: false })).toEqual(['Use 0x1234…5678 · This browser', 'Use 0x1234…5678 · Simple wallet', 'Lock'])
  })

  test('app bar offers Sign in only while signed out', () => {
    const bar = (signedIn: boolean) => html(<AppBar navOpen onToggleNav={noop} section="chains" profile={profile()} signedIn={signedIn} onSignIn={noop} />)
    expect(bar(false)).toMatch(/<button[^>]*>Sign in<\/button>/)
    expect(bar(true)).not.toContain('Sign in')
  })

  test('import dialog rejects "0x12" with "That isn\'t a private key"', () => {
    expect(checkPrivateKey('0x12')).toBe(NOT_A_KEY)
    expect(NOT_A_KEY).toBe("That isn't a private key")
    expect(checkPrivateKey(`0x${'ab'.repeat(32)}`)).toBeNull()
    expect(checkPrivateKey(`${'ab'.repeat(32)}`)).toBe(NOT_A_KEY)
    const h = html(<ImportKeyDialog onImport={async () => {}} onClose={noop} initial={{ value: '0x12', error: checkPrivateKey('0x12')! }} />)
    expect(h).toContain('role="alert"')
    expect(h).toContain("That isn't a private key")
  })

  test('import: Protect with Passkey · Passphrase · No protection, Passphrase first chosen, Passkey off without WebAuthn', () => {
    for (const h of [html(<ImportKeyDialog onImport={async () => {}} onClose={noop} />)]) {
      expect(h).toContain('Protect with')
      expect(h).toMatch(/<input type="radio" disabled=""[^>]*name="protect-with"\/><svg[^>]*>.*?<\/svg>Passkey/)
      expect(h).toMatch(/<input type="radio"[^>]*name="protect-with" checked=""\/><svg[^>]*>.*?<\/svg>Passphrase/)
      expect(h).toMatch(/<input type="radio" style="[^"]*" name="protect-with"\/><svg[^>]*>.*?<\/svg>No protection/)
      expect(h).not.toContain('encrypted with your passphrase')
    }
  })

  test('unlock dialog: the purpose as intro, first-run copy, wrong passphrase inline', () => {
    const base = { busy: false, onSubmit: noop, onCancel: noop }
    expect(html(<UnlockDialog {...base} purpose="Deploy Household" firstRun={false} error="" />)).toContain('Deploy Household')
    expect(html(<UnlockDialog {...base} purpose="generate" firstRun error="" />)).toContain(FIRST_RUN)
    expect(FIRST_RUN).toBe("It encrypts the keys you protect with a passphrase; it can't be recovered.")
    expect(html(<UnlockDialog {...base} purpose="Read root" firstRun={false} error="Wrong passphrase" />)).toContain('Wrong passphrase')
  })

  test('first run asks to confirm the passphrase; a mismatch is refused', () => {
    const base = { busy: false, onSubmit: noop, onCancel: noop, error: '' }
    expect(html(<UnlockDialog {...base} purpose="generate" firstRun />)).toContain('Confirm passphrase')
    expect(html(<UnlockDialog {...base} purpose="Read root" firstRun={false} />)).not.toContain('Confirm passphrase')
    expect(confirmError('hunter2', 'hunter3')).toBe(MISMATCH)
    expect(MISMATCH).toBe("Passphrases don't match")
    expect(confirmError('hunter2', 'hunter2')).toBe('')
    expect(confirmError('hunter2', '')).toBe('') // not typed yet
  })
})

describe('nav pins (plan 52)', () => {
  const SHA = 'ab'.repeat(32)
  const c = (name: string, id: string, n: number, meta: ContractView['meta'] = {}): ContractView =>
    ({ name, address: `0x${String(n).padStart(40, '0')}`, recipe: `builtin:${id};sha256=${SHA}`, params: '', access: '0x0000000000000000000000000000000000000002', meta })
  const keys = c('keys', 'key-entries', 1, { nav: true, label: 'Signing keys' })
  const tok = c('tok', 'token', 2, { nav: true, position: 0, icon: 'Escrow' })
  const admins = c('admins', 'key-group', 3)
  const nav = (pins?: ReturnType<typeof navPins>, open = true) => html(
    <Shell navOpen={open} onToggleNav={noop} section="chains" onSection={noop} chainCount={2} pins={pins} profile={profile()} workerUrl="" />).split('aria-label="Primary"')[1]!.split('</nav>')[0]!.replaceAll('&amp;', '&')
  test('Review Focus 4: the chain\'s pinned contracts, in display order, under Contracts, each its icon and label linking to its app', () => {
    const h = nav(navPins('root', [keys, tok, admins]))
    expect(h.indexOf('aria-label="Contracts"')).toBeLessThan(h.indexOf('>tok<'))
    expect(h.indexOf('>tok<')).toBeLessThan(h.indexOf('>Signing keys<'))
    expect(h).toMatch(/<a [^>]*href="\?s=contracts&on=root&app=token&item=tok"[^>]*>.*?>tok</)
    expect(h).toMatch(/<a [^>]*href="\?s=contracts&on=root&app=keys"[^>]*>.*?>Signing keys</)
    expect(h).not.toContain('admins')
    expect(h).toContain(TYPES.Escrow.icon)
  })
  test('Review Focus 4: that chain only; unpinning or uninstalling removes it; none without a chain or pins', () => {
    expect(nav(navPins('other', [keys]))).toContain('on=other&app=keys')
    expect(nav(navPins('root', [keys, { ...tok, meta: { ...tok.meta, nav: undefined } }]))).not.toContain('>tok<')
    expect(nav(navPins('root', [keys]))).not.toContain('>tok<')
    expect(navPins('root', [admins])).toEqual([])
    expect(navPins(undefined, [keys])).toEqual([])
    expect(nav(undefined)).not.toContain('<a ')
  })
  test('a collapsed nav shows the pin\'s icon, named by its label', () => {
    const h = nav(navPins('root', [keys]), false)
    expect(h).toMatch(/<a [^>]*aria-label="Signing keys"/); expect(h).not.toContain('>Signing keys<')
  })
})

