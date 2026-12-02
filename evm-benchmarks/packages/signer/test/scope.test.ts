import { expect, test } from 'bun:test'
import { encodeFunctionData, parseAbi, sha256, toBytes, type Address, type Hex } from 'viem'
import { inScope, type Payload, type Scope } from '../src/index'

const contract: Address = '0x00000000000000000000000000000000000000c0'
const session: Address = '0x0000000000000000000000000000000000000055'
const other: Address = '0x00000000000000000000000000000000000000ff'
const salt: Hex = `0x${'ab'.repeat(32)}`
const scope: Scope = { chain: 'c1', chainId: 31337, salt, contract, functions: ['0x12345678'], session }

const ACTION = { Action: [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] }
const action = (o: { chainId?: number; salt?: Hex; to?: Address; data?: Hex } = {}): Payload => ({
  kind: 'typed',
  typedData: {
    domain: { name: 'KeyGroup', version: '1', chainId: o.chainId ?? 31337, verifyingContract: o.to ?? contract, salt: o.salt ?? salt },
    types: ACTION, primaryType: 'Action',
    message: { data: o.data ?? '0x12345678abcd', nonce: `0x${'00'.repeat(32)}`, deadline: 1 },
  },
})
const APPROVE = parseAbi(['function approve(address key, bytes32 siteHash, uint64 expiry, bool chainWrite, (address target, bool read, bool write)[] grants)'])
const days = (n: number) => BigInt(Math.floor(Date.now() / 1000) + n * 24 * 3600)
type Approve = { to?: Address; expiry?: bigint; chainWrite?: boolean; grants?: { target: Address; read: boolean; write: boolean }[] }
const approve = (target: Address, o: Approve = {}) => action({
  to: o.to ?? session,
  data: encodeFunctionData({ abi: APPROVE, functionName: 'approve',
    args: [other, `0x${'11'.repeat(32)}`, o.expiry ?? days(30), o.chainWrite ?? false, o.grants ?? [{ target, read: true, write: true }]] }),
})

test('wallet mode: a matching Action is in scope', () => {
  expect(inScope(scope, 'wallet', action())).toBe(true)
  expect(inScope({ ...scope, contract: contract.toUpperCase().replace('0X', '0x') as Address }, 'wallet', action())).toBe(true)
  expect(inScope({ ...scope, functions: undefined, salt: undefined }, 'wallet', action({ data: '0xdeadbeef' }))).toBe(true)
})
test('wallet mode: another chainId, salt, verifyingContract or selector is not', () => {
  expect(inScope(scope, 'wallet', action({ chainId: 1 }))).toBe(false)
  expect(inScope(scope, 'wallet', action({ salt: `0x${'cd'.repeat(32)}` }))).toBe(false)
  expect(inScope(scope, 'wallet', action({ to: other }))).toBe(false)
  expect(inScope(scope, 'wallet', action({ data: '0xdeadbeef00' }))).toBe(false)
})
test('wallet mode: data shorter than a selector is not', () => {
  expect(inScope(scope, 'wallet', action({ data: '0x1234' }))).toBe(false)
  expect(inScope({ ...scope, functions: undefined }, 'wallet', action({ data: '0x' }))).toBe(false)
  expect(inScope({ ...scope, functions: ['0x12345678'] }, 'wallet', action({ data: '0x12345678' }))).toBe(true)
})
test('session mode: an approve targeting scope.contract on scope.session is in scope', () => {
  expect(inScope(scope, 'session', approve(contract))).toBe(true)
})
test('session mode: chainWrite, no grants, or an expiry past 31 days is not', () => {
  expect(inScope(scope, 'session', approve(contract, { chainWrite: true }))).toBe(false)
  expect(inScope(scope, 'session', approve(contract, { grants: [] }))).toBe(false)
  expect(inScope(scope, 'session', approve(contract, { expiry: days(40) }))).toBe(false)
  expect(inScope(scope, 'session', approve(contract, { expiry: days(30) }))).toBe(true)
})
test('session mode: another target, or another verifyingContract, is not', () => {
  expect(inScope(scope, 'session', approve(other))).toBe(false)
  expect(inScope(scope, 'session', approve(contract, { to: contract }))).toBe(false)
  expect(inScope(scope, 'session', action({ to: session }))).toBe(false)
  expect(inScope({ ...scope, session: undefined }, 'session', approve(contract))).toBe(false)
})
test('only an exact Action is in scope: primaryType and types bind what gets hashed', () => {
  const p = action()
  const td = (o: Partial<Payload['typedData']>): Payload => ({ kind: 'typed', typedData: { ...p.typedData, ...o } })
  const DOMAIN = [{ name: 'name', type: 'string' }]
  expect(inScope(scope, 'wallet', td({ primaryType: 'Order', types: { ...ACTION, Order: [{ name: 'x', type: 'uint256' }] } }))).toBe(false)
  expect(inScope(scope, 'wallet', td({ primaryType: 'EIP712Domain' }))).toBe(false)
  expect(inScope(scope, 'wallet', td({ types: { ...ACTION, EIP712Domain: DOMAIN } }))).toBe(false)
  expect(inScope(scope, 'wallet', td({ types: { ...ACTION, Extra: [{ name: 'x', type: 'uint256' }] } }))).toBe(false)
  expect(inScope(scope, 'wallet', td({ types: { Action: [{ name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] } }))).toBe(false)
  expect(inScope(scope, 'wallet', td({ types: { Action: [...ACTION.Action, { name: 'x', type: 'uint256' }] } }))).toBe(false)
  expect(inScope(scope, 'session', { kind: 'typed', typedData: { ...approve(contract).typedData, types: { ...ACTION, EIP712Domain: DOMAIN } } })).toBe(false)
})

// transactions and requests (plan 53)
const tx = (o: { chainId?: number; to?: Address | null; data?: Hex } = {}): Payload => ({
  kind: 'transaction',
  tx: { chainId: o.chainId ?? 31337, nonce: 0, ...(o.to === null ? {} : { to: o.to ?? contract }), data: o.data ?? '0x12345678abcd', gas: '30000' },
})
const req = (target: string): Payload => ({
  kind: 'request',
  request: { method: 'POST', target, bodySha256: 'ab'.repeat(32), ts: '1700000000', nonce: 'n-1' },
})
const wide: Scope = { chain: '*', chainId: 31337, contract: '*', deploy: true }

test('a narrow grant: a transaction to its contract and selector is in scope', () => {
  expect(inScope(scope, 'wallet', tx())).toBe(true)
  expect(inScope({ ...scope, functions: undefined }, 'wallet', tx({ data: '0xdeadbeef' }))).toBe(true)
  expect(inScope({ ...scope, functions: undefined }, 'wallet', tx({ data: '0x' }))).toBe(false)
})
test('a narrow grant refuses a transaction to another contract, a deploy, another selector or chainId', () => {
  expect(inScope(scope, 'wallet', tx({ to: other }))).toBe(false)
  expect(inScope(scope, 'wallet', tx({ to: null }))).toBe(false)
  expect(inScope(scope, 'wallet', tx({ data: '0xdeadbeef' }))).toBe(false)
  expect(inScope(scope, 'wallet', tx({ data: '0x1234' }))).toBe(false)
  expect(inScope(scope, 'wallet', tx({ chainId: 1 }))).toBe(false)
})
const sha = (s: string) => sha256(toBytes(s)).slice(2)
/** A request carrying its body, so the wallet can check what it signs. */
const reqB = (method: string, target: string, body: string, bodySha256 = sha(body)): Payload =>
  ({ kind: 'request', request: { method, target, bodySha256, ts: '1700000000', nonce: 'n-1', body } })
const callBody = (to: string) => JSON.stringify({ to, data: '0x12345678' })
test('a narrow grant signs request auth only for its nonce, submit, and a call to its own contract, body attached', () => {
  for (const p of [reqB('GET', '/chains/c1/nonce', ''), reqB('POST', '/chains/c1/submit', '{"txs":[]}'), reqB('POST', '/chains/c1/call', callBody(contract)),
    reqB('POST', '/chains/c1/call', callBody(contract.toLowerCase()))]) expect(inScope(scope, 'wallet', p)).toBe(true)
  for (const p of [
    req('/chains/c1/submit'), // no body: the wallet can't see what it signs
    reqB('POST', '/chains/c1/submit', '{"txs":[]}', 'ab'.repeat(32)), // body and hash differ
    reqB('POST', '/chains/c1/call', callBody(other)), reqB('POST', '/chains/c1/call', 'not json'), reqB('POST', '/chains/c1/call', '{}'),
    reqB('GET', '/chains/c1', ''), reqB('GET', '/chains/c1/blocks?after=3', ''), reqB('GET', '/chains/c1/nonce?x=1', ''), reqB('POST', '/chains/c1/nonce', ''),
    reqB('GET', '/chains/c1/submit', ''), reqB('POST', '/chains/c2/submit', '{"txs":[]}'), reqB('POST', '/chains', '{}'),
  ]) expect(inScope(scope, 'wallet', p)).toBe(false)
})
test('a chain-wide grant reads and writes anything its key can (no body needed); a body given must match its hash', () => {
  for (const t of ['/chains/c1', '/chains/c1/blocks?after=3', '/chains/c1?x=1']) expect(inScope({ ...scope, contract: '*' }, 'wallet', req(t))).toBe(true)
  expect(inScope(wide, 'wallet', reqB('POST', '/chains/c2/call', callBody(other)))).toBe(true)
  expect(inScope(wide, 'wallet', reqB('POST', '/chains/c2/call', callBody(other), 'ab'.repeat(32)))).toBe(false)
  for (const t of ['/chains/c2/submit', '/chains/c10/submit', '/chains/c1x', '/chains', '/health', '/chains/c1/../c2/submit', '/chains/c1/%2E%2E/c2', '/chains/c1/./x', 'chains/c1/submit'])
    expect(inScope({ ...scope, contract: '*' }, 'wallet', req(t))).toBe(false)
})
test('a deploy needs deploy: true', () => {
  expect(inScope({ ...scope, deploy: true }, 'wallet', tx({ to: null, data: '0x6080' }))).toBe(true)
  expect(inScope({ ...wide, deploy: undefined }, 'wallet', tx({ to: null }))).toBe(false)
})
test("a chain-wide grant: contract '*' any target, chain '*' any chain's requests", () => {
  expect(inScope(wide, 'wallet', tx({ to: other, data: '0xdeadbeef' }))).toBe(true)
  expect(inScope(wide, 'wallet', tx({ to: null }))).toBe(true)
  expect(inScope(wide, 'wallet', tx({ chainId: 1 }))).toBe(false)
  expect(inScope(wide, 'wallet', action({ to: other, data: '0xdeadbeef' }))).toBe(true)
  for (const t of ['/chains', '/chains/c2/submit', '/chains/anything']) expect(inScope(wide, 'wallet', req(t))).toBe(true)
  for (const t of ['/health', '/chainsx', '/chains/c2/../../x']) expect(inScope(wide, 'wallet', req(t))).toBe(false)
  expect(inScope({ ...scope, contract: '*' }, 'wallet', req('/chains/c2/submit'))).toBe(false)
})
test("'*' grants only in wallet mode; session mode signs no transaction or request", () => {
  expect(inScope({ ...wide, session }, 'session', approve(contract))).toBe(false)
  expect(inScope({ ...scope, chain: '*' }, 'session', approve(contract))).toBe(false)
  expect(inScope(scope, 'session', tx())).toBe(false)
  expect(inScope(scope, 'session', req('/chains/c1/submit'))).toBe(false)
})
