import { expect, test } from 'bun:test'
import { PROTOCOL, parseReply, parseRequest, type Request } from '../src/index'

const payload = { kind: 'typed', typedData: { domain: { chainId: 1 }, types: {}, primaryType: 'Action', message: {} } } as const
const requests: Request[] = [
  { v: PROTOCOL, id: '1', op: 'keys' },
  { v: PROTOCOL, id: '2', op: 'grant', request: { chain: 'c', chainId: 1, contract: '0x00000000000000000000000000000000000000c0', purpose: 'p', keys: [] } },
  { v: PROTOCOL, id: '3', op: 'sign', grant: 'g', payload, purpose: 'p' },
  { v: PROTOCOL, id: '4', op: 'revoke', grant: 'g' },
]

test('parseRequest round-trips each op', () => {
  for (const r of requests) expect(parseRequest(JSON.parse(JSON.stringify(r)))).toEqual(r)
})
test('parseRequest: not ours or malformed is undefined', () => {
  expect(parseRequest({ ...requests[0], v: 'mychain-wallet/2' })).toBeUndefined()
  expect(parseRequest({ v: PROTOCOL, op: 'keys' })).toBeUndefined()
  expect(parseRequest({ v: PROTOCOL, id: '1', op: 'steal' })).toBeUndefined()
  expect(parseRequest({ v: PROTOCOL, id: '3', op: 'sign', grant: 'g' })).toBeUndefined()
  for (const m of [null, undefined, 'keys', 42, []]) expect(parseRequest(m)).toBeUndefined()
})
test('parseReply: ok, error and ready', () => {
  const ok = { v: PROTOCOL, id: '1', ok: true, result: [] }
  const err = { v: PROTOCOL, id: '1', ok: false, code: 'denied', message: 'no' }
  const ready = { v: PROTOCOL, op: 'ready' }
  for (const r of [ok, err, ready]) expect(parseReply(r)).toEqual(r as never)
  expect(parseReply({ ...err, code: 'weird' })).toBeUndefined()
  expect(parseReply({ ...ok, v: 'x' })).toBeUndefined()
  expect(parseReply({ v: PROTOCOL, ok: true })).toBeUndefined()
  expect(parseReply('ready')).toBeUndefined()
})
