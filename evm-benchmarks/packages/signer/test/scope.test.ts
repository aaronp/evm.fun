import { expect, test } from 'bun:test'
import { encodeFunctionData, parseAbi, type Address, type Hex } from 'viem'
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
const approve = (target: Address, to: Address = session) => action({
  to,
  data: encodeFunctionData({ abi: APPROVE, functionName: 'approve', args: [other, `0x${'11'.repeat(32)}`, 1n, false, [{ target, read: true, write: true }]] }),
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
test('session mode: an approve targeting scope.contract on scope.session is in scope', () => {
  expect(inScope(scope, 'session', approve(contract))).toBe(true)
})
test('session mode: another target, or another verifyingContract, is not', () => {
  expect(inScope(scope, 'session', approve(other))).toBe(false)
  expect(inScope(scope, 'session', approve(contract, contract))).toBe(false)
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
