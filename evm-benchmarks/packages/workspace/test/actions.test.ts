import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, parseSignature, serializeCompactSignature, signatureToCompactSignature, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyGroup } from '@evmb/contracts'
import { BrowserKeyStore, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import { MemoryWorkspaceStorage, Workspace, checkSignature, type PendingAction } from '../src'
import { admin, startWorker, wasm } from './harness'

const acct = (n: string) => privateKeyToAccount(keccak256(toBytes(n)))
// M: this browser's key; X: an outside key only this test holds; B, K: keys acted on
const M = acct('act-m'), X = acct('act-x'), B = acct('act-b'), K = acct('act-k')
let w: Awaited<ReturnType<typeof startWorker>>
let ws: Workspace
const persistence = new MemoryKeyPersistence()
const keys = new BrowserKeyStore({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
/** X's signature of `p`, from its json alone (as a pasted script would). */
const signX = (p: PendingAction) => X.signTypedData(JSON.parse(p.json))
const members = async () => (await ws.identity('root'))!.keys.map((k) => k.key)
const opts = () => ({ workerUrl: w.url, keys, me: M.address, storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore() })
const pending = (p: PendingAction | void) => { if (!p) throw new Error('expected a PendingAction'); return p }

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('act-m')))
  for (const a of [M, X]) await w.adminCall(w.me, KeyGroup.abi as Abi, 'add', [a.address, 'secp256k1', 'k', ''])
  ws = await Workspace.open(opts())
}, 120_000)
afterAll(() => w.stop())

test('a held key adds through act: no PendingAction, the Acted signer is this key', async () => {
  expect(await ws.addKey('root', B.address, 'b', M.address)).toBeUndefined()
  expect(await members()).toContain(B.address)
  const [ev] = (await ws.events('root', w.me, KeyGroup.abi as Abi)).filter((e) => e.name === 'Acted')
  expect(ev!.args.signer).toBe(M.address)
})

test('a wrong signature is refused locally, nothing sent', async () => {
  const p = pending(await ws.removeKey('root', B.address, X.address))
  const other = await M.signTypedData(JSON.parse(p.json))
  expect(await checkSignature(p, other)).toBe(false)
  expect(await checkSignature(p, '0x1234')).toBe(false)
  const n = await w.as(M).nonce('root')
  await expect(ws.submitSigned(p, other)).rejects.toThrow(`That signature isn’t from ${X.address.slice(0, 6)}…${X.address.slice(-4)}.`)
  expect(await w.as(M).nonce('root')).toBe(n)
  expect(await members()).toContain(B.address)
})

test('removeKey by X: PendingAction, signed from its json, lands; the same signature again: nonce used', async () => {
  const p = pending(await ws.removeKey('root', admin.address, X.address))
  expect(p.by).toBe(X.address)
  expect(JSON.parse(p.json).types.EIP712Domain.map((f: { name: string }) => f.name)).toEqual(['name', 'version', 'chainId', 'verifyingContract', 'salt'])
  const sig = await signX(p)
  expect(await checkSignature(p, sig)).toBe(true)
  // the same signature in EIP-2098 compact form (64 bytes) recovers to X, but OZ refuses it on chain
  expect(await checkSignature(p, serializeCompactSignature(signatureToCompactSignature(parseSignature(sig))))).toBe(false)
  await ws.submitSigned(p, sig)
  expect(await members()).not.toContain(admin.address)
  await expect(ws.submitSigned(p, sig)).rejects.toThrow('nonce used')
})

test('revokeSession by X: signed, revoked', async () => {
  const fresh = await Workspace.open(opts())
  const expiry = Math.floor(Date.now() / 1000) + 600
  const ap = pending(await fresh.approveSession('root', { key: K.address, origin: 'http://site.test', expiry, chainWrite: false, grants: [] }, X.address))
  await fresh.submitSigned(ap, await signX(ap))
  const rp = pending(await fresh.revokeSession('root', K.address, X.address))
  await fresh.submitSigned(rp, await signX(rp))
  const s = (await fresh.sessions('root')).find((x) => x.key === K.address)!
  expect(s.approvedBy).toBe(X.address)
  expect(s.revoked).toBe(true)
})

test('removing the last key: last key, before any PendingAction', async () => {
  const p = pending(await ws.removeKey('root', B.address, X.address))
  await ws.submitSigned(p, await signX(p))
  expect(await ws.removeKey('root', X.address)).toBeUndefined()
  expect(await members()).toEqual([M.address])
  // a signer that holds nothing: M's removal would be a PendingAction, but the simulation refuses first
  const unheld = await Workspace.open({ ...opts(), signer: { has: async () => false, signTypedData: async () => { throw new Error('no') } } })
  await expect(unheld.removeKey('root', M.address)).rejects.toThrow('last key')
})
