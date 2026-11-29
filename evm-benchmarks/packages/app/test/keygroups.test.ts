import { describe, expect, test } from 'bun:test'
import type { KeyGroupView, KeyView } from '@evmb/workspace'
import { keyGroupError, walletMix, walletRows } from '../src/keygroups/view'

const LABELS = [{ id: 'this-browser', label: 'This browser' }, { id: 'manual', label: 'Copy and paste' }, { id: 'simple-wallet', label: 'Simple wallet' }]
const key = (n: number, walletId: string): KeyView => ({ key: `0x${String(n).repeat(40)}` as KeyView['key'], algorithm: 'secp256k1', name: `k${n}`, signingUrl: walletId, walletId, addedAt: 0 })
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
      { id: 'manual', label: 'Copy and paste', onChain: 0 },
      { id: 'simple-wallet', label: 'Simple wallet', onChain: 2 },
    ])
  })
})

describe('keyGroupError', () => {
  test('maps last key', () => {
    expect(keyGroupError(new Error('last key'))).toBe('A key group needs at least one key.')
    expect(keyGroupError(new Error('execution reverted: last key'))).toBe('A key group needs at least one key.')
  })
  test('else the error as text', () => expect(keyGroupError(new Error('name taken'))).toBe('name taken'))
})
