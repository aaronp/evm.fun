import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, parseSignature, serializeCompactSignature, signatureToCompactSignature, toBytes, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyGroup } from '@evmb/contracts'
import { BrowserKeyStore, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore } from '@evmb/node'
import type { Grant, Wallet } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace, siteHash } from '../src'
import { startWorker, wasm } from './harness'

const acct = (n: string) => privateKeyToAccount(keccak256(toBytes(n)))
// M: this browser's own key (o.me); X: the local wallet's key; B: keys acted on
const M = acct('act-m'), X = acct('act-x')
const B = (n: number) => acct(`act-b${n}`).address
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
let w: Awaited<ReturnType<typeof startWorker>>
let ws: Workspace
const store = () => { const persistence = new MemoryKeyPersistence(); return new BrowserKeyStore({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) }) }
const keys = store(), walletKeys = store()
const auto = { decide: async (_r: unknown, held: Hex[]) => ({ key: held[0]!, mode: 'wallet' as const, policy: 'auto' as const }), confirm: async () => true }
// memory wallets whose keys are in root's `me` (an outsider's isn't)
const inMe = [memoryWallet(), memoryWallet(), memoryWallet(), memoryWallet(), memoryWallet({ mode: 'session' })]
const [scoped, deny, revoked, badSig, session] = inMe
const outsider = memoryWallet()
const members = async () => (await ws.identity('root'))!.keys.map((k) => k.key)
const sent = () => w.as(M).nonce('root')
/** `inner`, counting its grants and keeping the last; `then` wraps each grant it returns. */
const counting = (inner: Wallet, then = (g: Grant) => g) => {
  const c = { n: 0, last: undefined as Grant | undefined, then, wallet: { keys: inner.keys, grant: async (r) => (c.n++, (c.last = c.then(await inner.grant(r)))) } as Wallet }
  return c
}

beforeAll(async () => {
  w = await startWorker()
  await keys.importKey(keccak256(toBytes('act-m')))
  await walletKeys.importKey(keccak256(toBytes('act-x')))
  for (const a of [M.address, X.address, ...inMe.map((h) => h.held)]) await w.adminCall(w.me, KeyGroup.abi as Abi, 'add', [a, 'secp256k1', 'k', ''])
  ws = await Workspace.open({ workerUrl: w.url, keys, me: M.address, storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), wallet: localWallet(walletKeys, auto) })
}, 120_000)
afterAll(() => w.stop())

test('eligible: the chain\'s `me` members', async () => {
  expect(await ws.eligible('root', w.me, 'add')).toEqual(await members())
})

test('a local wallet adds: sent from me, the Acted signer is the wallet\'s key', async () => {
  const n = await sent()
  await ws.addKey('root', B(1), 'b1')
  expect(await members()).toContain(B(1))
  expect(await sent()).toBe(n + 1)
  const [ev] = (await ws.events('root', w.me, KeyGroup.abi as Abi)).filter((e) => e.name === 'Acted')
  expect(ev!.args.signer).toBe(X.address)
})

test('a wallet whose key isn\'t in `me`: refused with the copy, nothing sent', async () => {
  // a wallet that grants its own key whatever it was asked
  const liar: Wallet = { keys: outsider.wallet.keys, grant: (r) => outsider.wallet.grant({ ...r, keys: [outsider.held] }) }
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', liar)).rejects.toThrow('This wallet\'s key isn\'t one this chain allows for Add b2 to your keys.')
  expect(await sent()).toBe(n)
  expect(await members()).not.toContain(B(2))
})

test('a grant for another scope: refused, nothing sent', async () => {
  const other = counting(scoped.wallet, (g) => ({ ...g, scope: { ...g.scope, salt: `0x${'11'.repeat(32)}` } }))
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', other.wallet)).rejects.toThrow('The wallet granted a different scope than was asked.')
  expect(await sent()).toBe(n)
})

test('a grant for another function: refused, nothing sent', async () => {
  const other = counting(scoped.wallet, (g) => ({ ...g, scope: { ...g.scope, functions: ['0x12345678'] } }))
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', other.wallet)).rejects.toThrow('The wallet granted a different scope than was asked.')
  expect(await sent()).toBe(n)
})

test('a grant wider than asked (any function): refused, nothing sent', async () => {
  const other = counting(scoped.wallet, (g) => ({ ...g, scope: { ...g.scope, functions: undefined } }))
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', other.wallet)).rejects.toThrow('The wallet granted a different scope than was asked.')
  expect(await sent()).toBe(n)
})

test('a wallet that denies: denied, nothing sent', async () => {
  deny.answer('deny')
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', deny.wallet)).rejects.toMatchObject({ code: 'denied' })
  expect(await sent()).toBe(n)
})

test('a signature not 65 bytes from the grant\'s key: refused, nothing sent', async () => {
  const bad = { sig: async (_t: unknown, real: Hex) => real }
  const c = counting(badSig.wallet, (g) => ({ ...g, signer: () => ({ key: g.key, sign: async (p, purpose) => bad.sig(p.typedData, await g.signer().sign(p, purpose)) }) }))
  const n = await sent()
  bad.sig = (t) => M.signTypedData(t as never)
  await expect(ws.addKey('root', B(3), 'b3', c.wallet)).rejects.toThrow(`That signature isn’t from ${short(badSig.held)}.`)
  // the right key's signature in EIP-2098 compact form (64 bytes) recovers, but OZ refuses it on chain
  bad.sig = async (_t, real) => serializeCompactSignature(signatureToCompactSignature(parseSignature(real)))
  await expect(ws.addKey('root', B(3), 'b3', c.wallet)).rejects.toThrow(`That signature isn’t from ${short(badSig.held)}.`)
  expect(await sent()).toBe(n)
  expect(await members()).not.toContain(B(3))
})

test('a cached grant since revoked: asked for once more; revoked again surfaces revoked', async () => {
  const c = counting(revoked.wallet)
  await ws.addKey('root', B(4), 'b4', c.wallet)
  await ws.addKey('root', B(5), 'b5', c.wallet)
  expect(c.n).toBe(1)
  await c.last!.revoke()
  await ws.addKey('root', B(6), 'b6', c.wallet)
  expect(c.n).toBe(2)
  expect(await members()).toEqual(expect.arrayContaining([B(4), B(5), B(6)]))
  // every grant it gives from now on is already revoked
  await c.last!.revoke()
  c.then = (g) => (void g.revoke(), g)
  const n = await sent()
  await expect(ws.addKey('root', B(7), 'b7', c.wallet)).rejects.toMatchObject({ code: 'revoked' })
  expect(c.n).toBe(3)
  expect(await sent()).toBe(n)
})

test('an identity action through a session-mode grant: refused, the grant revoked, nothing sent', async () => {
  let revokes = 0
  const c = counting(session.wallet, (g) => ({ ...g, revoke: async () => { revokes++; throw new Error('wallet gone') } }))
  const n = await sent()
  await expect(ws.addKey('root', B(8), 'b8', c.wallet)).rejects.toThrow('This wallet offered a session; identity changes need the wallet\'s own signature.')
  expect(revokes).toBe(1)
  expect(await sent()).toBe(n)
  expect(await members()).not.toContain(B(8))
  // not cached: the next action asks again
  await expect(ws.addKey('root', B(8), 'b8', c.wallet)).rejects.toThrow('identity changes need')
  expect(c.n).toBe(2)
})

test('sessionGrant from a session-mode wallet: me approved for the site, granted the contract', async () => {
  const { profile } = (await ws.identity('root'))!
  const origin = 'http://site.test'
  const g = await ws.sessionGrant('root', profile, 'Use the profile', origin, session.wallet)
  expect(g.mode).toBe('session')
  const s = (await ws.sessions('root')).find((x) => x.key === M.address)!
  expect(s).toMatchObject({ siteHash: siteHash(origin, M.address), chainWrite: false, approvedBy: session.held, revoked: false })
  expect(s.grants).toEqual([{ target: profile, name: 'profile', read: true, write: true }])
  expect(s.expiry - Math.floor(Date.now() / 1000)).toBeGreaterThan(30 * 86400 - 60)
})
