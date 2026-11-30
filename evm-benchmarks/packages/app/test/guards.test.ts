import { expect, test } from 'bun:test'
import { isTop, stillSel } from '../src/shell/guards'

test('only the last open modal is on top', () => {
  const a = {}, b = {}
  expect(isTop([a, b], b)).toBe(true)
  expect(isTop([a, b], a)).toBe(false)
  expect(isTop([a], a)).toBe(true)
})
test('a late close applies only while the selection is still that key', () => {
  expect(stillSel('0xab', '0xAB')).toBe(true)
  expect(stillSel('0xcd', '0xab')).toBe(false)
  expect(stillSel(undefined, '0xab')).toBe(false)
})
