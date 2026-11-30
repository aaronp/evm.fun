import { expect, test } from 'bun:test'
import { createWallets } from '../src/index'
import { memoryWallet } from '../src/memory'

test('register then get', () => {
  const w = createWallets(), a = memoryWallet()
  w.register('a', a, 'Alpha')
  expect(w.get('a')).toEqual({ ok: true, wallet: a, label: 'Alpha' })
})
test('label defaults to id; unknown id not-found', () => {
  const w = createWallets(), a = memoryWallet()
  w.register('a', a)
  expect(w.get('a')).toEqual({ ok: true, wallet: a, label: 'a' })
  expect(w.get('zzz')).toEqual({ ok: false, reason: 'not-found' })
})
test('list in registration order; re-register replaces', () => {
  const w = createWallets()
  w.register('a', memoryWallet()); w.register('b', memoryWallet(), 'B')
  const a2 = memoryWallet()
  w.register('a', a2, 'A2')
  expect(w.list()).toEqual([{ id: 'a', label: 'A2' }, { id: 'b', label: 'B' }])
  expect(w.get('a')).toEqual({ ok: true, wallet: a2, label: 'A2' })
})
test('instances are independent', () => {
  const x = createWallets(), y = createWallets()
  x.register('a', memoryWallet())
  expect(y.get('a')).toEqual({ ok: false, reason: 'not-found' })
  expect(y.list()).toEqual([])
})
