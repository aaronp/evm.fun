import { expect, test } from 'bun:test'
import { abiHash, parseSessionRequest } from '../../packages/node/src/sessions'
import kv from '../../packages/node/test/fixtures/OpenKeyValueStore.json'
import { acceptReply, buildRequest } from './main'

const abi = kv.abi as never
const key = '0x1111111111111111111111111111111111111111'
const reply = { type: 'evmb:session', v: 1, id: 'p', node: 'n', chain: 'c', contract: key, expiry: 1, chainWrite: true }

test('buildRequest is a valid request for OpenKeyValueStore', () => {
  const r = buildRequest(key, abi, 3600)
  expect(parseSessionRequest(r)).toEqual(r)
  expect(r.want).toEqual({ name: 'OpenKeyValueStore', abiHash: abiHash(abi), market: 'open-kv' })
})

test('acceptReply takes only the app origin and the pending id', () => {
  const app = 'http://localhost:5174'
  expect(acceptReply('p', { origin: app, data: reply }, app)).toEqual(reply as never)
  expect(acceptReply('p', { origin: 'http://evil.test', data: reply }, app)).toBeNull()
  expect(acceptReply('other', { origin: app, data: reply }, app)).toBeNull()
  expect(acceptReply('p', { origin: app, data: { ...reply, type: 'x' } }, app)).toBeNull()
})
