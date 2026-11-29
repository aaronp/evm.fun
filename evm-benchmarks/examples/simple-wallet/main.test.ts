import { expect, test } from 'bun:test'
import { describe } from './describe'

const a = '0x1111111111111111111111111111111111111111'
const sel = (n: number) => `0x${n.toString(16).padStart(8, '0')}` as const

test('describe of a grant lists origin, purpose, chain, contract and each selector', () => {
  const lines = describe({ origin: 'http://app.test', purpose: 'play', chain: 'mychain', chainId: 7, contract: a, keys: [a], functions: [sel(1), sel(2)] })
  const all = lines.join('\n')
  for (const s of ['http://app.test', 'play', 'mychain', a, sel(1), sel(2)]) expect(all).toContain(s)
})

test('describe of a sign request shows the inner selector and deadline', () => {
  const data = '0xdeadbeef0000'
  const typedData = { domain: {}, types: {}, primaryType: 'Action', message: { data, deadline: 1700000000 } }
  const all = describe({ purpose: 'move', payload: { kind: 'typed', typedData } }).join('\n')
  expect(all).toContain('move')
  expect(all).toContain('0xdeadbeef')
  expect(all).toContain(new Date(1700000000 * 1000).toISOString())
})
