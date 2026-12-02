import { expect, test } from 'bun:test'
import { PROTOCOL, WalletError, type GrantRequest, type Wallet } from '@mychain/signer'
import { conformance } from '@mychain/signer/conformance'
import { memoryWallet } from '@mychain/signer/memory'
import { memoryLinks, popupLink, serveWallet, windowWallet } from '../src'

const APP = 'https://app.example'
const WALLET = 'https://wallet.example'
const EVIL = 'https://evil.example'
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms))

conformance('window', async () => {
  const h = memoryWallet()
  const { client, wallet } = memoryLinks(APP, WALLET)
  const stop = serveWallet(h.wallet, wallet)
  // generate and import relayed: the served memory wallet has both, its import screen answering as importUi says
  return { ...h, wallet: windowWallet(async () => client, { generator: ['secp256k1'], store: true }), close: async () => { stop(); client.close() } }
})

test('windowWallet without options offers neither generator nor store', () => {
  const w = windowWallet(async () => memoryLinks(APP, WALLET).client)
  expect('generator' in w).toBe(false)
  expect('store' in w).toBe(false)
})

test('generate and import to a served wallet without generator or store answer unavailable, not ok', async () => {
  const links = memoryLinks(APP, WALLET)
  serveWallet({ keys: async () => [], grant: async () => { throw new Error() } }, links.wallet)
  const got = received(links.client)
  links.forge('wallet', { v: PROTOCOL, id: 'g', op: 'generate', algorithm: 'secp256k1' }, APP)
  links.forge('wallet', { v: PROTOCOL, id: 'i', op: 'import' }, APP)
  await tick()
  expect(got.find(m => (m as { id?: string }).id === 'g')).toMatchObject({ ok: false, code: 'unavailable' })
  expect(got.find(m => (m as { id?: string }).id === 'i')).toMatchObject({ ok: false, code: 'unavailable' })
})

test('closing the link mid-import rejects unavailable', async () => {
  const links = memoryLinks(APP, WALLET)
  serveWallet({ keys: async () => [], grant: async () => { throw new Error() }, store: { import: () => new Promise(() => {}) } }, links.wallet)
  const p = windowWallet(async () => links.client, { store: true }).store!.import()
  await tick()
  links.wallet.close()
  expect(await p.catch(e => (e as WalletError).code)).toBe('unavailable')
})

const grantRequest = (keys: GrantRequest['keys']) =>
  ({ chain: 'c', chainId: 1, contract: '0x0000000000000000000000000000000000000001', purpose: 'p', keys }) as GrantRequest

/** Messages arriving at the client end, ready included. */
function received(l: ReturnType<typeof memoryLinks>['client']) {
  const got: unknown[] = []
  l.onMessage(m => got.push(m))
  return got
}

test('a request from an origin outside origins gets no reply and never reaches the wallet', async () => {
  const links = memoryLinks(APP, WALLET)
  let asked = 0
  serveWallet({ keys: async () => { asked++; return [] }, grant: async () => { throw new Error() } }, links.wallet, { origins: [APP] })
  const got = received(links.client)
  links.forge('wallet', { v: PROTOCOL, id: 'x', op: 'keys' }, EVIL)
  await tick()
  expect(asked).toBe(0)
  expect(got.filter(m => (m as { id?: string }).id === 'x')).toEqual([])
  links.forge('wallet', { v: PROTOCOL, id: 'y', op: 'keys' }, APP)
  await tick()
  expect(asked).toBe(1)
})

test('a request from the opaque origin null gets no reply and never reaches the wallet', async () => {
  const links = memoryLinks(APP, WALLET)
  let asked = 0
  serveWallet({ keys: async () => { asked++; return [] }, grant: async () => { asked++; throw new Error() } }, links.wallet)
  const got = received(links.client)
  links.forge('wallet', { v: PROTOCOL, id: 'x', op: 'keys' }, 'null')
  links.forge('wallet', { v: PROTOCOL, id: 'g', op: 'grant', request: grantRequest([]) }, 'null')
  await tick()
  expect(asked).toBe(0)
  expect(got.filter(m => (m as { id?: string }).id !== undefined)).toEqual([])
})

test('a sign arriving while the wallet revokes is refused revoked', async () => {
  const h = memoryWallet()
  let finish = () => {}
  const slow: Wallet = { keys: h.wallet.keys, grant: async r => ({ ...await h.wallet.grant(r), revoke: () => new Promise<void>(res => { finish = res }) }) }
  const links = memoryLinks(APP, WALLET)
  serveWallet(slow, links.wallet)
  const got = received(links.client)
  links.forge('wallet', { v: PROTOCOL, id: 'g', op: 'grant', request: grantRequest([h.held]) }, APP)
  await tick()
  const id = (got.find(m => (m as { id?: string }).id === 'g') as { result: { grant: string } }).result.grant
  links.forge('wallet', { v: PROTOCOL, id: 'r', op: 'revoke', grant: id }, APP)
  await tick()
  links.forge('wallet', { v: PROTOCOL, id: 's', op: 'sign', grant: id, purpose: 'p', payload: { kind: 'typed', typedData: { domain: {}, types: {}, primaryType: 'Action', message: {} } } }, APP)
  await tick()
  expect(got.find(m => (m as { id?: string }).id === 's')).toMatchObject({ ok: false, code: 'revoked' })
  finish()
})

test('the client ignores a reply from another origin', async () => {
  const links = memoryLinks(APP, WALLET)
  links.wallet.onMessage(async (m) => {
    const id = (m as { id: string }).id
    links.forge('client', { v: PROTOCOL, id, ok: true, result: [{ address: '0xbad' }] }, EVIL)
    await tick()
    links.wallet.post({ v: PROTOCOL, id, ok: true, result: [{ address: '0xgood' }] })
  })
  expect(await windowWallet(async () => links.client).keys()).toEqual([{ address: '0xgood' as never }])
})

test('closing the link mid-grant rejects unavailable within a second', async () => {
  const links = memoryLinks(APP, WALLET)
  serveWallet({ keys: async () => [], grant: () => new Promise(() => {}) }, links.wallet)
  const p = windowWallet(async () => links.client).grant(grantRequest([]))
  await tick()
  const t = Date.now()
  links.wallet.close()
  const e = await p.catch(e => e)
  expect(Date.now() - t).toBeLessThan(1000)
  expect(e).toBeInstanceOf(WalletError)
  expect((e as WalletError).code).toBe('unavailable')
})

test('the wallet page reloading mid-grant rejects unavailable, and the next call reopens', async () => {
  let opened = 0
  let current: ReturnType<typeof memoryLinks>
  const w = windowWallet(async () => {
    opened++
    current = memoryLinks(APP, WALLET)
    serveWallet({ keys: async () => [], grant: () => new Promise(() => {}) }, current.wallet)
    return current.client
  })
  const p = w.grant(grantRequest([]))
  await tick()
  const t = Date.now()
  current!.wallet.post({ v: PROTOCOL, op: 'ready' }) // the reloaded page says ready again
  const e = await p.catch(e => e)
  expect(Date.now() - t).toBeLessThan(1000)
  expect((e as WalletError).code).toBe('unavailable')
  await w.keys()
  expect(opened).toBe(2)
})

test('the wallet sees the client origin, not one the request claims', async () => {
  const h = memoryWallet()
  const seen: (string | undefined)[] = []
  const spy: Wallet = { keys: h.wallet.keys, grant: r => { seen.push(r.origin); return h.wallet.grant(r) } }
  const links = memoryLinks(APP, WALLET)
  serveWallet(spy, links.wallet)
  const w = windowWallet(async () => links.client)
  await w.grant(grantRequest([h.held]))
  await w.grant({ ...grantRequest([h.held]), origin: EVIL })
  expect(seen).toEqual([APP, APP])

  // A raw message carrying origin fails to parse: no reply, the wallet is not asked.
  const got = received(links.client)
  links.client.post({ v: PROTOCOL, id: 'claim', op: 'grant', request: { ...grantRequest([h.held]), origin: EVIL } })
  await tick()
  expect(seen).toEqual([APP, APP])
  expect(got).toEqual([])
})

test('a non-WalletError from the wallet reaches the client as unavailable', async () => {
  const links = memoryLinks(APP, WALLET)
  serveWallet({ keys: async () => { throw new Error('secret detail') }, grant: async () => { throw new WalletError('denied') } }, links.wallet)
  const w = windowWallet(async () => links.client)
  expect(await w.keys().catch(e => e.code)).toBe('unavailable')
  expect(await w.grant(grantRequest([])).catch(e => e.code)).toBe('denied')
})

test('a cancelled passphrase in the wallet (Error cancelled) reaches the client as denied, for generate, import, grant and sign', async () => {
  const links = memoryLinks(APP, WALLET)
  const no = async (): Promise<never> => { throw new Error('cancelled') }
  serveWallet({
    keys: async () => [], generator: { algorithms: ['secp256k1'], generate: no }, store: { import: no },
    grant: async () => ({ key: { address: '0x0000000000000000000000000000000000000001' }, scope: { chain: 'c', chainId: 1, contract: '0x0000000000000000000000000000000000000002', functions: [] }, mode: 'wallet', signer: () => ({ key: { address: '0x0000000000000000000000000000000000000001' }, sign: no }), revoke: async () => {} }) as never,
  }, links.wallet)
  const w = windowWallet(async () => links.client, { generator: ['secp256k1'], store: true })
  expect(await w.generator!.generate({ algorithm: 'secp256k1' }).catch(e => e.code)).toBe('denied')
  expect(await w.store!.import().catch(e => e.code)).toBe('denied')
  const g = await w.grant(grantRequest([]))
  expect(await g.signer().sign({ kind: 'typed', typedData: { domain: {}, types: {}, primaryType: 'Action', message: {} } }, 'p').catch(e => e.code)).toBe('denied')
  const links2 = memoryLinks(APP, WALLET)
  serveWallet({ keys: async () => [], grant: no }, links2.wallet)
  expect(await windowWallet(async () => links2.client).grant(grantRequest([])).catch(e => e.code)).toBe('denied')
})

test('windowWallet opens on first call, reuses while open, reopens once closed', async () => {
  let opened = 0
  let current: ReturnType<typeof memoryLinks>
  const w = windowWallet(async () => {
    opened++
    current = memoryLinks(APP, WALLET)
    serveWallet(memoryWallet().wallet, current.wallet)
    return current.client
  })
  expect(opened).toBe(0)
  await Promise.all([w.keys(), w.keys()])
  await w.keys()
  expect(opened).toBe(1)
  current!.client.close()
  await w.keys()
  expect(opened).toBe(2)
})

test('prime() opens the popup at once; the open after it takes that window and its ready: one window.open, not two', async () => {
  const g = globalThis as unknown as Record<string, unknown>
  const was = { window: g.window, add: g.addEventListener, remove: g.removeEventListener }
  const popup = { closed: false, postMessage() {}, close() { popup.closed = true } }
  const listeners: ((ev: { source: unknown; origin: string; data: unknown }) => void)[] = []
  let opened = 0
  g.window = { open: () => { opened++; return popup } }
  g.addEventListener = (_: string, f: never) => void listeners.push(f)
  g.removeEventListener = () => {}
  try {
    const open = popupLink(`${WALLET}/`)
    open.prime()
    expect(opened).toBe(1)
    // its ready arrives before the open (the app was still reading the chain): not missed
    listeners.forEach(f => f({ source: popup, origin: WALLET, data: { v: PROTOCOL, op: 'ready' } }))
    const link = await open()
    expect(opened).toBe(1)
    expect(link.closed()).toBe(false)
    open.prime() // a live popup: nothing new
    expect(opened).toBe(1)
    link.close()
    open.prime() // closed: a new one
    expect(opened).toBe(2)
  } finally {
    g.window = was.window; g.addEventListener = was.add; g.removeEventListener = was.remove
  }
})

test('a popup closed while a transaction or request awaits its confirm rejects unavailable', async () => {
  const h = memoryWallet()
  // the served wallet's signer waits on its confirm screen forever
  const pending: Wallet = { keys: h.wallet.keys, grant: async r => ({ ...await h.wallet.grant(r), signer: () => ({ key: { address: h.held }, sign: () => new Promise(() => {}) }) }) }
  const payloads = [
    { kind: 'transaction', tx: { chainId: 1, nonce: 0, to: '0x0000000000000000000000000000000000000001', data: '0x12345678', gas: '21000' } },
    { kind: 'request', request: { method: 'POST', target: '/chains/c/submit', bodySha256: 'ab'.repeat(32), ts: '1', nonce: 'n' } },
  ] as const
  for (const payload of payloads) {
    const links = memoryLinks(APP, WALLET)
    serveWallet(pending, links.wallet)
    const g = await windowWallet(async () => links.client).grant(grantRequest([h.held]))
    const p = g.signer().sign(payload, 'p')
    await tick()
    links.wallet.close()
    expect(await p.catch(e => (e as WalletError).code)).toBe('unavailable')
  }
})

test("a grant's signer whose popup closed rejects unavailable without reopening it (no window.open outside a click)", async () => {
  const h = memoryWallet()
  let opened = 0
  let current: ReturnType<typeof memoryLinks>
  const w = windowWallet(async () => {
    opened++
    current = memoryLinks(APP, WALLET)
    serveWallet(h.wallet, current.wallet)
    return current.client
  })
  const g = await w.grant(grantRequest([h.held]))
  current!.client.close()
  const tx = { kind: 'transaction', tx: { chainId: 31337, nonce: 0, to: g.scope.contract, data: '0x12345678', gas: '21000' } } as const
  expect(await g.signer().sign(tx as never, 'p').catch((e) => (e as WalletError).code)).toBe('unavailable')
  await g.revoke() // gone with its window: nothing to ask
  expect(opened).toBe(1)
})
