// Cases every Wallet must pass, registered as bun:test tests.
import { expect, test } from 'bun:test'
import { encodeFunctionData, parseAbi, recoverTypedDataAddress, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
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
  const data = g.mode === 'wallet'
    ? `${o.selector ?? SELECTOR}abcd` as Hex
    : encodeFunctionData({ abi: SESSION_APPROVE, functionName: 'approve', args: [random(), bytes32(), o.expiry ?? inDays(30), o.chainWrite ?? false, o.noGrants ? [] : [{ target: o.target ?? scope.contract, read: true, write: true }]] })
  const verifyingContract = o.to ?? (g.mode === 'wallet' ? scope.contract : scope.session!)
  return {
    kind: 'typed',
    typedData: {
      domain: { name: 'Conformance', version: '1', chainId: o.chainId ?? scope.chainId, verifyingContract, salt: o.salt ?? scope.salt },
      types: ACTION, primaryType: 'Action',
      message: { data, nonce: bytes32(), deadline: Math.floor(Date.now() / 1000) + 3600 },
    },
  }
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
    const lower = (s: Scope) => ({ chain: s.chain, chainId: s.chainId, salt: s.salt?.toLowerCase(), contract: s.contract.toLowerCase(),
      functions: s.functions?.map(f => f.toLowerCase()), session: s.session?.toLowerCase() })
    expect(lower(g.scope)).toEqual(lower(r))
  })
  run('its signer signs 65 bytes that recover to the held key', async h => {
    const g = await granted(h)
    const p = payload(g)
    const sig = await g.signer().sign(p, 'conformance')
    expect(sig).toMatch(/^0x[0-9a-fA-F]{130}$/)
    expect((await recoverTypedDataAddress({ ...p.typedData, signature: sig } as never)).toLowerCase()).toBe(h.held.toLowerCase())
  })
  run('an out-of-scope payload rejects out-of-scope', async h => {
    const g = await granted(h)
    const out: Override[] = [{ to: random() }, { chainId: g.scope.chainId + 1 }, { salt: bytes32() }]
    if (g.mode === 'wallet') out.push({ selector: '0xdeadbeef' })
    else out.push({ target: random() }, { chainWrite: true }, { noGrants: true }, { expiry: inDays(40) })
    for (const o of out) await rejects(g.signer().sign(payload(g, o), 'conformance'), 'out-of-scope')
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
