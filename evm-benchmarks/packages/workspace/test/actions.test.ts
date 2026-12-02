import { afterAll, beforeAll, expect, test } from 'bun:test'
import { keccak256, parseSignature, serializeCompactSignature, signatureToCompactSignature, toBytes, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyEntries, KeyGroup } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { MemoryFollowerStore, codeHash } from '@evmb/node'
import { createWallets, type Grant, type Wallet } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { localWallet } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace, siteHash } from '../src'
import { startWorker, wasm, sessionOf } from './harness'

const acct = (n: string) => privateKeyToAccount(keccak256(toBytes(n)))
// M: this browser's own key (o.me); X: the local wallet's key; B: keys acted on
const M = acct('act-m'), X = acct('act-x')
const B = (n: number) => acct(`act-b${n}`).address
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
let w: Awaited<ReturnType<typeof startWorker>>
let ws: Workspace
const store = () => { const persistence = new MemoryKeyPersistence(); return new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) }) }
const keys = store(), walletKeys = store()
const auto = { decide: async (_r: unknown, held: Hex[]) => ({ key: held[0]!, mode: 'wallet' as const, policy: 'auto' as const }), confirm: async () => true }
// memory wallets whose keys are in root's `me`, each recorded under its own wallet id (an outsider's isn't)
const inMe = [memoryWallet(), memoryWallet(), memoryWallet(), memoryWallet(), memoryWallet({ mode: 'session' })]
const [scoped, deny, revoked, badSig, session] = inMe
const ids = ['scoped', 'deny', 'revoked', 'badSig', 'session']
const outsider = memoryWallet(), w2 = memoryWallet()
// a key of `me` recorded under 'liar' (the liar wallet doesn't hold it), and one under a wallet this app hasn't registered
const L = acct('act-liar').address, MM = acct('act-metamask').address
const wallets = createWallets()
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
  const tagged: [string, string][] = [[M.address, ''], [X.address, ''], ...inMe.map((h, i): [string, string] => [h.held, ids[i]!]), [L, 'liar'], [MM, 'metamask']]
  for (const [a] of tagged) await w.adminCall(w.me, KeyGroup.abi as Abi, 'add', [a])
  // each key's wallet id is its entry's, on root's bootstrap
  await w.rootEntries(tagged.filter(([, id]) => id).map(([a, id]) => [a as Hex, id]))
  inMe.forEach((h, i) => wallets.register(ids[i]!, h.wallet))
  wallets.register('w2', w2.wallet, 'Wallet two')
  // the default registered last: signers lists it first anyway
  wallets.register('local', localWallet(walletKeys, auto), 'This browser')
  ws = await Workspace.open({ workerUrl: w.url, sessions: await sessionOf(keys, M.address), storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), wallets, defaultWallet: 'local' })
}, 120_000)
afterAll(() => w.stop())

test('eligible: the chain\'s `me` members, with their wallet ids', async () => {
  const e = await ws.eligible('root', w.me, 'add')
  expect(e.map((k) => k.key)).toEqual(await members())
  expect(e.find((k) => k.key === X.address)!.walletId).toBe('')
  expect(e.find((k) => k.key === L)!.walletId).toBe('liar')
})

test('signers: registered wallets holding an eligible key, the default first; an unregistered wallet id left out', async () => {
  expect(await ws.signers('root', w.me)).toEqual([
    { id: 'local', label: 'This browser' }, ...ids.map((id) => ({ id, label: id })),
  ])
})

test('a key with an empty wallet id is signed via the default wallet: sent from me, the Acted signer is its key', async () => {
  const n = await sent()
  await ws.addKey('root', B(1), 'b1', '')
  expect(await members()).toContain(B(1))
  expect(await sent()).toBe(n + 1)
  const [ev] = (await ws.events('root', w.me, KeyGroup.abi as Abi)).filter((e) => e.name === 'Acted')
  expect(ev!.args.signer).toBe(X.address)
})

test('a key added without an entry reads as unregistered, its wallet the default', async () => {
  await ws.addKey('root', B(9), 'phone', 'simple-wallet')
  expect((await ws.identity('root'))!.keys.find((k) => k.key === B(9))).toMatchObject({ name: 'unregistered', walletId: '', signingUrl: '', registered: false })
})

test('signWith a wallet not set up: refused with the copy, nothing sent', async () => {
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', '', 'nope')).rejects.toThrow('No wallet "nope" is set up in this app.')
  expect(await sent()).toBe(n)
})

test('signWith a wallet holding no eligible key: refused with the copy, nothing sent', async () => {
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', '', 'w2')).rejects.toThrow('No key on this chain is held by Wallet two.')
  expect(await sent()).toBe(n)
})

test('issueCode / revokeCode through w2: the code\'s issuer is w2\'s key, sent from me', async () => {
  await w.adminCall(w.me, KeyGroup.abi as Abi, 'add', [w2.held])
  await w.adminCall((await ws.contracts('root')).find((c) => c.name === 'keys')!.address, KeyEntries.abi, 'register', [w2.held, '0x', 'secp256k1', 'w2', 'w2'])
  const n = await sent()
  const { code } = await ws.issueCode({ label: 'from w2', validFor: '1h', uses: 1 }, 'w2')
  expect(await sent()).toBe(n + 1)
  const listed = () => ws.codes().then((cs) => cs.find((c) => c.hash === codeHash(code))!)
  expect(await listed()).toMatchObject({ label: 'from w2', issuer: w2.held, status: 'active' })
  await ws.revokeCode(codeHash(code), 'w2')
  expect((await listed()).status).toBe('revoked')
  const ev = (await ws.events('root', (await ws.contracts('root')).find((c) => c.name === 'onboarding')!.address, KeyGroup.abi as Abi)).filter((e) => e.name === 'Acted')
  expect(ev.map((e) => e.args.signer)).toEqual([w2.held, w2.held])
})

test('a wallet whose key isn\'t in `me`: refused with the copy, nothing sent', async () => {
  // a wallet that grants its own key whatever it was asked
  wallets.register('liar', { keys: outsider.wallet.keys, grant: (r) => outsider.wallet.grant({ ...r, keys: [outsider.held] }) })
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', '', 'liar')).rejects.toThrow('This wallet\'s key isn\'t one this chain allows for Add b2 to your keys.')
  expect(await sent()).toBe(n)
  expect(await members()).not.toContain(B(2))
})

test('a grant for another scope: refused, nothing sent', async () => {
  const other = counting(scoped.wallet, (g) => ({ ...g, scope: { ...g.scope, salt: `0x${'11'.repeat(32)}` } }))
  wallets.register('scoped', other.wallet)
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', '', 'scoped')).rejects.toThrow('The wallet granted a different scope than was asked.')
  expect(await sent()).toBe(n)
})

test('a grant for another function: refused, nothing sent', async () => {
  const other = counting(scoped.wallet, (g) => ({ ...g, scope: { ...g.scope, functions: ['0x12345678'] } }))
  wallets.register('scoped', other.wallet)
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', '', 'scoped')).rejects.toThrow('The wallet granted a different scope than was asked.')
  expect(await sent()).toBe(n)
})

test('a grant wider than asked (any function): refused, nothing sent', async () => {
  const other = counting(scoped.wallet, (g) => ({ ...g, scope: { ...g.scope, functions: undefined } }))
  wallets.register('scoped', other.wallet)
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', '', 'scoped')).rejects.toThrow('The wallet granted a different scope than was asked.')
  expect(await sent()).toBe(n)
})

test('a wallet that denies: denied, nothing sent', async () => {
  deny.answer('deny')
  const n = await sent()
  await expect(ws.addKey('root', B(2), 'b2', '', 'deny')).rejects.toMatchObject({ code: 'denied' })
  expect(await sent()).toBe(n)
})

test('a signature not 65 bytes from the grant\'s key: refused, nothing sent', async () => {
  const bad = { sig: async (_t: unknown, real: Hex) => real }
  const c = counting(badSig.wallet, (g) => ({ ...g, signer: () => ({ key: g.key, sign: async (p, purpose) => bad.sig(p.kind === 'typed' ? p.typedData : undefined, await g.signer().sign(p, purpose)) }) }))
  wallets.register('badSig', c.wallet)
  const n = await sent()
  bad.sig = (t) => M.signTypedData(t as never)
  await expect(ws.addKey('root', B(3), 'b3', '', 'badSig')).rejects.toThrow(`That signature isn’t from ${short(badSig.held)}.`)
  // the right key's signature in EIP-2098 compact form (64 bytes) recovers, but OZ refuses it on chain
  bad.sig = async (_t, real) => serializeCompactSignature(signatureToCompactSignature(parseSignature(real)))
  await expect(ws.addKey('root', B(3), 'b3', '', 'badSig')).rejects.toThrow(`That signature isn’t from ${short(badSig.held)}.`)
  expect(await sent()).toBe(n)
  expect(await members()).not.toContain(B(3))
})

test('a cached grant since revoked: asked for once more; revoked again surfaces revoked', async () => {
  const c = counting(revoked.wallet)
  wallets.register('revoked', c.wallet)
  await ws.addKey('root', B(4), 'b4', '', 'revoked')
  await ws.addKey('root', B(5), 'b5', '', 'revoked')
  expect(c.n).toBe(1)
  await c.last!.revoke()
  await ws.addKey('root', B(6), 'b6', '', 'revoked')
  expect(c.n).toBe(2)
  expect(await members()).toEqual(expect.arrayContaining([B(4), B(5), B(6)]))
  // every grant it gives from now on is already revoked
  await c.last!.revoke()
  c.then = (g) => (void g.revoke(), g)
  const n = await sent()
  await expect(ws.addKey('root', B(7), 'b7', '', 'revoked')).rejects.toMatchObject({ code: 'revoked' })
  expect(c.n).toBe(3)
  expect(await sent()).toBe(n)
})

test('a cached grant whose key is no longer eligible: not reused, asked for again', async () => {
  // a wallet holding two keys of `me`, granting whichever the request lists first
  const a = memoryWallet(), b = memoryWallet()
  const pair = counting({
    keys: async () => [...await a.wallet.keys(), ...await b.wallet.keys()],
    grant: (r) => (r.keys.some((k) => k.toLowerCase() === a.held.toLowerCase()) ? a : b).wallet.grant(r),
  })
  wallets.register('pair', pair.wallet)
  const entries = (await ws.contracts('root')).find((c) => c.name === 'keys')!.address
  for (const h of [a, b]) {
    await w.adminCall(w.me, KeyGroup.abi as Abi, 'add', [h.held])
    await w.adminCall(entries, KeyEntries.abi, 'register', [h.held, '0x', 'secp256k1', 'k', 'pair'])
  }
  await ws.addKey('root', B(10), 'b10', '', 'pair')
  expect(pair.last!.key.address).toBe(a.held)
  await w.adminCall(w.me, KeyGroup.abi as Abi, 'remove', [a.held])
  await ws.addKey('root', B(11), 'b11', '', 'pair')
  expect(pair.n).toBe(2)
  expect(pair.last!.key.address).toBe(b.held)
  expect(await members()).toEqual(expect.arrayContaining([B(10), B(11)]))
})

test('an identity action through a session-mode grant: refused, the grant revoked, nothing sent', async () => {
  let revokes = 0
  const c = counting(session.wallet, (g) => ({ ...g, revoke: async () => { revokes++; throw new Error('wallet gone') } }))
  wallets.register('session', c.wallet)
  const n = await sent()
  await expect(ws.addKey('root', B(8), 'b8', '', 'session')).rejects.toThrow('This wallet offered a session; identity changes need the wallet\'s own signature.')
  expect(revokes).toBe(1)
  expect(await sent()).toBe(n)
  expect(await members()).not.toContain(B(8))
  // not cached: the next action asks again
  await expect(ws.addKey('root', B(8), 'b8', '', 'session')).rejects.toThrow('identity changes need')
  expect(c.n).toBe(2)
})

test('sessionGrant from a session-mode wallet: me approved for the site, granted the contract', async () => {
  const { profile } = (await ws.identity('root'))!
  const origin = 'http://site.test'
  wallets.register('session', session.wallet)
  const g = await ws.sessionGrant('root', profile, 'Use the profile', origin, 'session')
  expect(g.mode).toBe('session')
  const s = (await ws.sessions('root')).find((x) => x.key === M.address)!
  expect(s).toMatchObject({ siteHash: siteHash(origin, M.address), chainWrite: false, approvedBy: session.held, revoked: false })
  expect(s.grants).toEqual([{ target: profile, name: 'profile', read: true, write: true }])
  expect(s.expiry - Math.floor(Date.now() / 1000)).toBeGreaterThan(30 * 86400 - 60)
})
