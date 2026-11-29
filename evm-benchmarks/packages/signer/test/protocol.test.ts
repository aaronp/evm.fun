import { expect, test } from 'bun:test'
import { PROTOCOL, parseReply, parseRequest, type Request } from '../src/index'

const payload = { kind: 'typed', typedData: { domain: { chainId: 1 }, types: {}, primaryType: 'Action', message: {} } } as const
const requests: Request[] = [
  { v: PROTOCOL, id: '1', op: 'keys' },
  { v: PROTOCOL, id: '2', op: 'grant', request: { chain: 'c', chainId: 1, contract: '0x00000000000000000000000000000000000000c0', purpose: 'p', keys: [] } },
  { v: PROTOCOL, id: '3', op: 'sign', grant: 'g', payload, purpose: 'p' },
  { v: PROTOCOL, id: '4', op: 'revoke', grant: 'g' },
  { v: PROTOCOL, id: '5', op: 'generate', algorithm: 'secp256k1' },
  { v: PROTOCOL, id: '6', op: 'import' },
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
test('parseRequest: generate needs a non-empty algorithm', () => {
  for (const algorithm of [undefined, '', 1, null]) expect(parseRequest({ v: PROTOCOL, id: '5', op: 'generate', algorithm })).toBeUndefined()
  expect(parseRequest({ v: PROTOCOL, id: '5', op: 'generate' })).toBeUndefined()
})
test('parseRequest: a malformed grant request is undefined', () => {
  const grant = requests[1] as Extract<Request, { op: 'grant' }>
  const bad: Record<string, unknown>[] = [
    { origin: 'https://evil.example' }, { chainId: undefined }, { chainId: 1.5 }, { chainId: '1' }, { chain: 1 },
    { contract: undefined }, { purpose: undefined }, { keys: undefined }, { keys: [1] }, { keys: 'k' },
    { salt: 1 }, { salt: 'ab' }, { functions: '0x12345678' }, { functions: [1] }, { functions: ['12345678'] }, { session: 1 },
  ]
  for (const b of bad) expect(parseRequest({ ...grant, request: { ...grant.request, ...b } })).toBeUndefined()
  expect(parseRequest({ ...grant, request: {} })).toBeUndefined()
  const full = { ...grant, request: { ...grant.request, salt: `0x${'ab'.repeat(32)}`, functions: ['0x12345678'], session: '0x0000000000000000000000000000000000000055' } }
  expect(parseRequest(full)).toEqual(full as Request)
})
test('parseRequest: a malformed sign payload is undefined', () => {
  const sign = requests[2] as Extract<Request, { op: 'sign' }>
  for (const p of [{}, { ...payload, kind: 'message' }, { kind: 'typed' }, { kind: 'typed', typedData: 'x' }])
    expect(parseRequest({ ...sign, payload: p })).toBeUndefined()
  for (const k of ['domain', 'types', 'primaryType', 'message']) {
    const typedData: Record<string, unknown> = { ...payload.typedData }
    delete typedData[k]
    expect(parseRequest({ ...sign, payload: { kind: 'typed', typedData } })).toBeUndefined()
  }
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
