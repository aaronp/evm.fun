import { describe, expect, test } from 'bun:test'
import { encodeAbiParameters, keccak256, type Abi } from 'viem'
import { abiHash, parseSessionRequest, siteHash } from '../src/sessions'
import OpenKeyValueStore from './fixtures/OpenKeyValueStore.json'

const abi = OpenKeyValueStore.abi as Abi
const key = '0x1111111111111111111111111111111111111111'

describe('abiHash', () => {
  test('ignores function order and events; one input type changes it', () => {
    const fns = abi.filter((x) => x.type === 'function')
    const ev = { type: 'event', name: 'Set', inputs: [{ name: 'k', type: 'string', indexed: false }] } as const
    expect(abiHash([ev, ...[...fns].reverse()] as Abi)).toBe(abiHash(abi))
    const set = fns.find((f) => f.name === 'set')!
    const changed = fns.map((f) => (f === set ? { ...f, inputs: [{ name: 'k', type: 'string' }, { name: 'v', type: 'bytes' }] } : f))
    expect(abiHash(changed as Abi)).not.toBe(abiHash(abi))
  })
})

test('siteHash is keccak256(abi.encode(origin, key))', () => {
  const o = 'http://localhost:5180'
  expect(siteHash(o, key)).toBe(keccak256(encodeAbiParameters([{ type: 'string' }, { type: 'address' }], [o, key])))
})

describe('parseSessionRequest', () => {
  const ok = { type: 'evmb:session-request', v: 1, id: 'r1', key, want: { name: 'Open key–value store', abiHash: abiHash(abi), market: 'open-kv' }, ttl: 3600 }
  test('accepts the v1 shape', () => {
    expect(parseSessionRequest(ok)).toEqual(ok as never)
    const { market: _, ...want } = ok.want
    expect(parseSessionRequest({ ...ok, want })).toEqual({ ...ok, want } as never)
  })
  test('rejects anything malformed', () => {
    for (const bad of [
      { ...ok, type: 'evmb:session' }, { ...ok, v: 2 }, { ...ok, key: '0x1234' }, { ...ok, want: { ...ok.want, abiHash: 'zz' } },
      { ...ok, want: { ...ok.want, abiHash: '0x12' } }, { ...ok, ttl: -1 }, { ...ok, ttl: 1.5 }, { ...ok, ttl: '3600' }, null, 'x', [ok],
    ]) expect(parseSessionRequest(bad)).toBeNull()
  })
})
