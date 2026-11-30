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
  test('the kind has a View; a group shows its members, unregistered muted, Add key, no Remove group', async () => {
    const { kinds } = await import('../src/apps/kinds')
    expect(kinds().find((k) => k.id === 'key-group')?.View).toBeDefined()
    const { renderToString } = await import('react-dom/server')
    const { ChainKeysCard } = await import('../src/identity/IdentityCard')
    const g = group('ops', [key(1, 'this-browser'), { ...key(2, ''), registered: false }])
    const h = renderToString(createElement(ChainKeysCard, { chain: 'root', group: g, wallets: LABELS, onKeys: async () => [], onAdd: async () => {}, onRemove: async () => {} })).replaceAll('<!-- -->', '')
    expect(h).toContain('Key group ops'); expect(h).toContain('k1'); expect(h).toContain('k2'); expect(h).toContain('Add key'); expect(h).not.toContain('Remove group')
    // the unregistered key's name is muted (the registered one's is bold)
    expect(h).toMatch(/color:#475467[^>]*>k2</); expect(h).toMatch(/font-weight:600[^>]*>k1</)
    const { KeyGroupBody } = await import('../src/keygroups/KeyGroupView')
    const body = (error?: string, grp?: typeof g) => renderToString(createElement(KeyGroupBody, { group: grp, error }, 'MEMBERS')).replaceAll('<!-- -->', '')
    expect(body()).toContain('Reading'); expect(body()).not.toContain('MEMBERS')
    expect(body('boom')).toContain('boom'); expect(body('boom')).not.toContain('MEMBERS')
    expect(body('boom', g)).toMatch(/boom.*MEMBERS/)
    expect(body(PREDATES)).toContain(PREDATES)
  })
})
