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

// plan 53: transaction and request payloads, chain-wide scopes
const txPayload = { kind: 'transaction', tx: { chainId: 31337, nonce: 0, to: '0x00000000000000000000000000000000000000c0', data: '0x12345678', gas: '30000' } } as const
const reqPayload = { kind: 'request', request: { method: 'POST', target: '/chains/c1/submit?x=1', bodySha256: 'ab'.repeat(32), ts: '1700000000', nonce: '0b0e4c3a-1d2f-4a5b-8c9d-0e1f2a3b4c5d' } } as const
const sign = requests[2] as Extract<Request, { op: 'sign' }>
const grantReq = requests[1] as Extract<Request, { op: 'grant' }>

test('parseRequest: transaction and request payloads round-trip', () => {
  const { to: _to, ...deploy } = txPayload.tx
  for (const payload of [txPayload, { kind: 'transaction', tx: deploy }, reqPayload]) {
    const m = { ...sign, payload }
    expect(parseRequest(JSON.parse(JSON.stringify(m)))).toEqual(m as Request)
  }
})
test('parseRequest: a malformed transaction payload is undefined', () => {
  const bad: Record<string, unknown>[] = [
    { chainId: '1' }, { chainId: 1.5 }, { nonce: -1 }, { nonce: undefined }, { to: 1 }, { to: '*' }, { data: 'ab' }, { data: undefined },
    { gas: 30000 }, { gas: '0x10' }, { gas: '' }, { gas: '-1' },
    { chainId: -1 }, { nonce: 1.5 }, { to: '0x00c0' }, { to: `0x${'g0'.repeat(20)}` }, { to: `0x${'00'.repeat(21)}` }, { data: '0x123' }, { data: '0xzz' },
  ]
  for (const b of bad) expect(parseRequest({ ...sign, payload: { kind: 'transaction', tx: { ...txPayload.tx, ...b } } })).toBeUndefined()
  expect(parseRequest({ ...sign, payload: { kind: 'transaction' } })).toBeUndefined()
})
test('parseRequest: a malformed request payload is undefined (no field may break the message lines)', () => {
  const bad: Record<string, unknown>[] = [
    { method: 'post' }, { method: 'GET /x' }, { method: '' }, { target: 'chains/c1' }, { target: '/chains/c1 x' }, { target: '/a\nb' },
    { bodySha256: 'AB'.repeat(32) }, { bodySha256: 'ab' }, { ts: '17e9' }, { ts: 1 }, { nonce: '' }, { nonce: 'a\nb' }, { nonce: undefined },
  ]
  for (const b of bad) expect(parseRequest({ ...sign, payload: { kind: 'request', request: { ...reqPayload.request, ...b } } })).toBeUndefined()
})
test("parseRequest: a grant request may be chain-wide ('*') and ask for deploy", () => {
  const wide = { ...grantReq, request: { ...grantReq.request, chain: '*', contract: '*', deploy: true } }
  expect(parseRequest(wide)).toEqual(wide as Request)
  for (const b of [{ deploy: 'yes' }, { contract: 'c0' }, { contract: '**' }])
    expect(parseRequest({ ...grantReq, request: { ...grantReq.request, ...b } })).toBeUndefined()
})
