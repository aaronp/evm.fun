// Cases every Wallet must pass, registered as bun:test tests.
import { expect, test } from 'bun:test'
import { encodeFunctionData, parseAbi, parseTransaction, sha256, toBytes, recoverMessageAddress, recoverTransactionAddress, recoverTypedDataAddress, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { requestMessage } from './protocol'
import { WalletError, type Grant, type GrantRequest, type Payload, type Scope, type Wallet } from './types'

/** A wallet under test holding `held`; `answer` sets how it answers the next grant prompt, `importUi` how its import screen answers next. */
export type Harness = { wallet: Wallet; held: Address; answer(next: 'approve' | 'deny'): void; importUi?(answer: 'ok' | 'cancel'): void; close?(): Promise<void> }

const SESSION_APPROVE = parseAbi(['function approve(address key, bytes32 siteHash, uint64 expiry, bool chainWrite, (address target, bool read, bool write)[] grants)'])
const ACTION = { Action: [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] }
const random = (): Address => privateKeyToAddress(generatePrivateKey())
const bytes32 = (): Hex => generatePrivateKey()
const SELECTOR: Hex = '0x12345678'

function request(keys: Address[]): GrantRequest {
  return { chain: 'conformance', chainId: 31337, salt: bytes32(), contract: random(), functions: [SELECTOR], session: random(), purpose: 'conformance', keys }
}

type Override = { to?: Address; chainId?: number; salt?: Hex; selector?: Hex; target?: Address; chainWrite?: boolean; noGrants?: boolean; expiry?: bigint }
const inDays = (n: number) => BigInt(Math.floor(Date.now() / 1000) + n * 24 * 3600)

/** An Action in `g`'s scope (an approve on the Session in session mode), with `o` taking it out. */
function payload(g: Grant, o: Override = {}): Payload {
  const { scope } = g
  // a chain-wide scope ('*') takes any contract: a random one
  const contract = scope.contract === '*' ? random() : scope.contract
  const data = g.mode === 'wallet'
    ? `${o.selector ?? SELECTOR}abcd` as Hex
    : encodeFunctionData({ abi: SESSION_APPROVE, functionName: 'approve', args: [random(), bytes32(), o.expiry ?? inDays(30), o.chainWrite ?? false, o.noGrants ? [] : [{ target: o.target ?? contract, read: true, write: true }]] })
  const verifyingContract = o.to ?? (g.mode === 'wallet' ? contract : scope.session!)
  return {
    kind: 'typed',
    typedData: {
      domain: { name: 'Conformance', version: '1', chainId: o.chainId ?? scope.chainId, verifyingContract, salt: o.salt ?? scope.salt },
      types: ACTION, primaryType: 'Action',
      message: { data, nonce: bytes32(), deadline: Math.floor(Date.now() / 1000) + 3600 },
    },
  }
}

/** A transaction in `g`'s scope (any `to` under `'*'`); `to: null` makes it a deploy. */
function txOf(g: Grant, o: { to?: Address | null; chainId?: number; selector?: Hex } = {}): Payload {
  const to = o.to === null ? undefined : o.to ?? (g.scope.contract === '*' ? random() : g.scope.contract)
  return { kind: 'transaction', tx: { chainId: o.chainId ?? g.scope.chainId, nonce: 7, ...(to && { to }), data: `${o.selector ?? SELECTOR}abcd`, gas: '210000' } }
}
/**
 * A worker request on `chain` (`g`'s own by default), its body attached: a submit, or `o.method`/`o.path` (under the chain) with
 * `o.body`; `o.noBody` leaves the body off, `o.sha` claims another hash.
 */
function requestOf(g: Grant, chain = g.scope.chain === '*' ? 'any' : g.scope.chain, o: { method?: string; path?: string; body?: string; noBody?: boolean; sha?: string } = {}): Payload {
  const body = o.body ?? JSON.stringify({ txs: [] })
  return { kind: 'request', request: { method: o.method ?? 'POST', target: `/chains/${chain}/${o.path ?? 'submit'}`, bodySha256: o.sha ?? sha256(toBytes(body)).slice(2),
    ts: String(Date.now()), nonce: 'conformance-1', ...(o.noBody ? {} : { body }) } }
}

async function rejects(p: Promise<unknown>, code: WalletError['code']) {
  const e = await p.then(() => undefined, (e: unknown) => e)
  expect(e).toBeInstanceOf(WalletError)
  expect((e as WalletError).code).toBe(code)
}

export function conformance(name: string, setup: () => Promise<Harness>): void {
  const run = (title: string, body: (h: Harness) => Promise<void>) => test(`${name}: ${title}`, async () => {
    const h = await setup()
    try { await body(h) } finally { await h.close?.() }
  })
  const granted = async (h: Harness) => { h.answer('approve'); return h.wallet.grant(request([h.held])) }

  run('keys() includes the held key', async h => {
    expect((await h.wallet.keys()).map(k => k.address.toLowerCase())).toContain(h.held.toLowerCase())
  })
  run('an approved grant uses the held key, for exactly the requested scope', async h => {
    h.answer('approve')
    const r = request([h.held])
    const g = await h.wallet.grant(r)
    expect(g.key.address.toLowerCase()).toBe(h.held.toLowerCase())
    const lower = (s: Scope) => ({ chain: s.chain, chainId: s.chainId, salt: s.salt?.toLowerCase(), contract: s.contract.toLowerCase(), deploy: s.deploy,
      functions: s.functions?.map(f => f.toLowerCase()), session: s.session?.toLowerCase() })
    expect(lower(g.scope)).toEqual(lower(r))
  })
  run('its signer signs 65 bytes that recover to the held key', async h => {
    const g = await granted(h)
    const p = payload(g)
    const sig = await g.signer().sign(p, 'conformance')
    expect(sig).toMatch(/^0x[0-9a-fA-F]{130}$/)
    if (p.kind !== 'typed') throw new Error('an Action is typed data')
    expect((await recoverTypedDataAddress({ ...p.typedData, signature: sig } as never)).toLowerCase()).toBe(h.held.toLowerCase())
  })
  run('an out-of-scope payload rejects out-of-scope', async h => {
    const g = await granted(h)
    const out: Override[] = [{ to: random() }, { chainId: g.scope.chainId + 1 }, { salt: bytes32() }]
    if (g.mode === 'wallet') out.push({ selector: '0xdeadbeef' })
    else out.push({ target: random() }, { chainWrite: true }, { noGrants: true }, { expiry: inDays(40) })
    for (const o of out) await rejects(g.signer().sign(payload(g, o), 'conformance'), 'out-of-scope')
  })
  // Transactions and requests: a wallet-mode grant signs them in scope; a session-mode grant signs only an approve.
  run('an in-scope transaction signs to a signed eip1559 tx from the held key (session mode: out-of-scope)', async h => {
    const g = await granted(h)
    const p = txOf(g)
    if (g.mode === 'session') return rejects(g.signer().sign(p, 'conformance'), 'out-of-scope')
    const raw = await g.signer().sign(p, 'conformance')
    expect((await recoverTransactionAddress({ serializedTransaction: raw as never })).toLowerCase()).toBe(h.held.toLowerCase())
    expect(parseTransaction(raw)).toMatchObject({ type: 'eip1559', chainId: g.scope.chainId, nonce: 7, to: (g.scope.contract as string).toLowerCase(), gas: 210000n, data: '0x12345678abcd' })
    expect(parseTransaction(raw).value ?? 0n).toBe(0n)
  })
  run('an in-scope request signs the cf-chain v1 message with the held key (session mode: out-of-scope)', async h => {
    const g = await granted(h)
    const p = requestOf(g)
    if (g.mode === 'session') return rejects(g.signer().sign(p, 'conformance'), 'out-of-scope')
    const sig = await g.signer().sign(p, 'conformance')
    expect(sig).toMatch(/^0x[0-9a-fA-F]{130}$/)
    const message = requestMessage((p as Extract<Payload, { kind: 'request' }>).request)
    expect((await recoverMessageAddress({ message, signature: sig })).toLowerCase()).toBe(h.held.toLowerCase())
  })
  run('a narrow grant signs request auth only for its nonce, submit and a call to its contract, with the body (session mode: none)', async h => {
    const g = await granted(h)
    const c = g.scope.contract as Address
    const ins = [requestOf(g, undefined, { method: 'GET', path: 'nonce', body: '' }), requestOf(g),
      requestOf(g, undefined, { path: 'call', body: JSON.stringify({ to: c, data: '0x12' }) })]
    for (const p of ins) {
      if (g.mode === 'session') await rejects(g.signer().sign(p, 'conformance'), 'out-of-scope')
      else expect(await g.signer().sign(p, 'conformance')).toMatch(/^0x[0-9a-fA-F]{130}$/)
    }
    const outs = [requestOf(g, undefined, { noBody: true }), requestOf(g, undefined, { sha: 'ab'.repeat(32) }),
      requestOf(g, undefined, { path: 'call', body: JSON.stringify({ to: random(), data: '0x12' }) }),
      requestOf(g, undefined, { method: 'GET', path: 'blocks', body: '' })]
    for (const p of outs) await rejects(g.signer().sign(p, 'conformance'), 'out-of-scope')
  })
  run('an out-of-scope transaction or request rejects out-of-scope', async h => {
    const g = await granted(h)
    const out = [txOf(g, { to: random() }), txOf(g, { selector: '0xdeadbeef' }), txOf(g, { chainId: g.scope.chainId + 1 }), txOf(g, { to: null }), requestOf(g, 'another')]
    for (const p of out) await rejects(g.signer().sign(p, 'conformance'), 'out-of-scope')
  })
  run("a chain-wide grant ('*') signs a deploy, any target and any chain's request (session mode: out-of-scope)", async h => {
    h.answer('approve')
    const g = await h.wallet.grant({ ...request([h.held]), chain: '*', contract: '*', deploy: true, functions: undefined })
    expect(g.scope).toMatchObject({ chain: '*', contract: '*', deploy: true })
    const ps = [txOf(g, { to: null }), txOf(g, { selector: '0xdeadbeef' }), requestOf(g, 'one'), requestOf(g, 'another')]
    for (const p of ps) {
      if (g.mode === 'session') await rejects(g.signer().sign(p, 'conformance'), 'out-of-scope')
      else expect(await g.signer().sign(p, 'conformance')).toMatch(/^0x[0-9a-fA-F]+$/)
    }
  })
  run('after revoke, signing rejects revoked', async h => {
    const g = await granted(h)
    await g.revoke()
    await rejects(g.signer().sign(payload(g), 'conformance'), 'revoked')
  })
  run('a signer obtained before revoke rejects revoked after it', async h => {
    const g = await granted(h)
    const signer = g.signer()
    await g.revoke()
    await rejects(signer.sign(payload(g), 'conformance'), 'revoked')
  })
  run('a denied grant rejects denied', async h => {
    h.answer('deny')
    await rejects(h.wallet.grant(request([h.held])), 'denied')
  })
  run('a grant for keys it does not hold rejects not-found', async h => {
    h.answer('approve')
    await rejects(h.wallet.grant(request([random()])), 'not-found')
  })

  // Optional: each case passes without checking anything when the wallet lacks the property.
  const listed = async (h: Harness, a: Address) => expect((await h.wallet.keys()).map(k => k.address.toLowerCase())).toContain(a.toLowerCase())
  run('generated key is listed', async h => {
    const g = h.wallet.generator
    if (!g) return
    await listed(h, (await g.generate({ algorithm: g.algorithms[0]! })).address)
  })
  run('unknown algorithm is unavailable', async h => {
    if (!h.wallet.generator) return
    await rejects(h.wallet.generator.generate({ algorithm: 'no-such-algorithm' }), 'unavailable')
  })
  run('imported key is listed', async h => {
    if (!h.wallet.store) return
    h.importUi?.('ok')
    await listed(h, (await h.wallet.store.import()).address)
  })
  run('cancelled import is denied', async h => {
    if (!h.wallet.store || !h.importUi) return
    const before = (await h.wallet.keys()).length
    h.importUi('cancel')
    await rejects(h.wallet.store.import(), 'denied')
    expect((await h.wallet.keys()).length).toBe(before)
  })
}
