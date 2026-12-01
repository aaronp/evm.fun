import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { SignInNeeded } from '@evmb/workspace'
import { alert } from '../src/identity/IdentityCard'
import { isSignInCopy, readError, signInCopy } from '../src/state'
import { KeyChooser, chooserRows } from '../src/keys/KeyChooser'

describe('sign in', () => {
  test('a read stopped for sign-in reads "Sign in to read <chain>."; other refusals as before', () => {
    expect(readError(new SignInNeeded(), 'Household')).toBe('Sign in to read Household.')
    expect(signInCopy('Household')).toBe('Sign in to read Household.')
    expect(readError(new Error('no access to this chain'), 'Household')).toBe('Your key can’t read that chain. Ask its owner to add you.')
    expect(readError(new Error('boom'), 'Household')).toBe('boom')
  })

  test('a stopped read shows a Sign in button; other errors none', () => {
    expect(renderToString(alert(signInCopy('Household')) as ReactElement)).toMatch(/Sign in to read Household\.<button[^>]*>Sign in<\/button>/)
    expect(renderToString(alert('boom') as ReactElement)).not.toContain('button')
    // only copy made by signInCopy (or SignInNeeded's own message) gets the button, not look-alike text
    expect(isSignInCopy(new SignInNeeded().message)).toBe(true)
    expect(isSignInCopy('Sign in to read Elsewhere.')).toBe(false)
  })
})

describe('Sign in chooses a key', () => {
  const A = '0x00000000000000000000000000000000000000a1', B = '0x00000000000000000000000000000000000000b2', P = '0x00000000000000000000000000000000000000c3'
  const keys = [{ wallet: 'this-browser', label: 'This browser', key: A }, { wallet: 'this-browser', label: 'This browser', key: B }, { wallet: 'simple-wallet', label: 'Simple wallet', key: P }] as const
  const props = (o: Partial<Parameters<typeof KeyChooser>[0]> = {}) => ({
    rows: chooserRows([...keys], { wallet: 'simple-wallet', key: P }), sel: 0, protections: { [A]: 'Passphrase', [B]: 'No protection' },
    onSelect: () => {}, onChoose: () => {}, onClose: () => {}, onWallets: () => {}, ...o,
  })

  test('rows: the last used first and preselected, then the rest; each with its wallet and This browser\'s protection', () => {
    expect(chooserRows([...keys], { wallet: 'simple-wallet', key: P }).map((k) => k.key)).toEqual([P, A, B])
    expect(chooserRows([...keys]).map((k) => k.key)).toEqual([A, B, P])
    const h = renderToString(<KeyChooser {...props()} />).replaceAll('<!-- -->', '')
    expect(h).toContain('Choose a key')
    const rows = [...h.matchAll(/<label[^>]*>(.*?)<\/label>/g)].map((m) => m[1]!)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatch(/checked=""/)
    expect(rows[0]).toContain('0x0000…00c3')
    expect(rows[0]).toContain('Simple wallet')
    expect(rows[1]).toContain('Passphrase')
    expect(rows[2]).toContain('No protection')
    expect(rows[1]).not.toMatch(/checked=""/)
  })

  test('Sign in chooses the selected key and its wallet; no keys: a link to Wallets', () => {
    const chosen: unknown[] = []
    const modal = (p: ReturnType<typeof props>) => KeyChooser(p) as ReactElement<{ onConfirm(): void; canConfirm: boolean }>
    modal(props({ onChoose: (k) => chosen.push(k) })).props.onConfirm()
    modal(props({ sel: 2, onChoose: (k) => chosen.push(k) })).props.onConfirm()
    expect(chosen).toEqual([{ wallet: 'simple-wallet', key: P }, { wallet: 'this-browser', key: B }])
    const none = props({ rows: [] })
    expect(modal(none).props.canConfirm).toBe(false)
    expect(renderToString(<KeyChooser {...none} />)).toMatch(/No keys on this device yet\..*Open Wallets/)
  })
})
