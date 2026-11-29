import { describe, expect, test } from 'bun:test'
import type { Address } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { WalletError, type GrantRequest } from '@mychain/signer'
import { conformance } from '@mychain/signer/conformance'
import { cancelled, text } from '../src/state'
import { appWallets, browserWallet, manualWallet } from '../src/wallets/wallets'

/** A key store holding `accounts`, signing without a passphrase. */
const store = (...accounts: ReturnType<typeof privateKeyToAccount>[]) => ({
  list: async () => accounts.map((a) => a.address),
  resolve: async (a: Address) => {
    const acct = accounts.find((x) => x.address.toLowerCase() === a.toLowerCase())
    if (!acct) throw new Error('not held')
    return { withSigner: <A>(fn: (s: typeof acct) => Promise<A>) => fn(acct) }
  },
})
const request = (keys: Address[]): GrantRequest =>
  ({ chain: 'c', chainId: 31337, contract: '0x1000000000000000000000000000000000000001', functions: ['0x12345678'], purpose: 'Add a key', keys })

describe('this browser', () => {
  test('picks the first held key of the request, this browser’s own (me) first; none held: not-found', async () => {
    const a = privateKeyToAccount(generatePrivateKey()), me = privateKeyToAccount(generatePrivateKey())
    const w = browserWallet(store(a, me), undefined, me.address)
    expect((await w.grant(request([a.address, me.address]))).key.address).toBe(me.address)
    expect((await w.grant(request([a.address]))).key.address).toBe(a.address)
    const g = await browserWallet(store(a, me)).grant(request([me.address, a.address]))
    expect(g.key.address).toBe(me.address)
    expect(g.mode).toBe('wallet')
    const e = await w.grant(request([privateKeyToAccount(generatePrivateKey()).address])).catch((e) => e)
    expect(e).toBeInstanceOf(WalletError)
    expect(e.code).toBe('not-found')
  })
})

describe('appWallets', () => {
  const a = privateKeyToAccount(generatePrivateKey())
  const ui = { choose: async () => undefined, paste: async () => undefined }
  const deps = { keys: store(a), manual: ui, simpleUrl: 'http://localhost:5181' }
  test('registers this browser, copy and paste, and the simple wallet, by id with their labels', async () => {
    const { wallets } = appWallets(deps)
    expect(wallets.list()).toEqual([
      { id: 'this-browser', label: 'This browser' }, { id: 'manual', label: 'Copy and paste' }, { id: 'simple-wallet', label: 'Simple wallet' }])
    const browser = wallets.get('this-browser')
    expect(browser.ok && await browser.wallet.keys()).toEqual([{ address: a.address }])
    const manual = wallets.get('manual')
    expect(manual.ok && (await manual.wallet.grant(request([a.address])).catch((e) => e)).code).toBe('denied')
  })

  test('prime opens the simple wallet’s popup once, in the click; this browser and unknown ids: nothing', () => {
    const g = globalThis as { window?: unknown }
    const was = g.window
    let opened = 0
    g.window = { open: () => { opened++; return null } } // blocked: the primed open rejects, handled
    try {
      const { prime } = appWallets(deps)
      prime('this-browser')
      prime('manual')
      prime('metamask')
      expect(opened).toBe(0)
      prime('simple-wallet')
      expect(opened).toBe(1)
    } finally { g.window = was }
  })
})

describe('copy and paste', () => {
  test('a chosen key outside the request is not-found; a closed paste is denied, nothing signed', async () => {
    const a = privateKeyToAccount(generatePrivateKey())
    const outside = manualWallet({ choose: async () => privateKeyToAccount(generatePrivateKey()).address, paste: async () => undefined })
    expect((await outside.grant(request([a.address])).catch((e) => e)).code).toBe('not-found')
    const w = manualWallet({ choose: async (r) => r.keys[0], paste: async () => undefined })
    const g = await w.grant(request([a.address]))
    const p = { kind: 'typed' as const, typedData: { domain: { chainId: 31337, verifyingContract: g.scope.contract }, types: { Action: [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] }, primaryType: 'Action', message: { data: '0x12345678', nonce: `0x${'00'.repeat(32)}`, deadline: 0 } } }
    expect((await g.signer().sign(p, 'Add a key').catch((e) => e)).code).toBe('denied')
  })
})

test('a wallet prompt closed or denied shows nothing, as a cancelled passphrase; its other refusals show', () => {
  expect(cancelled(new WalletError('denied'))).toBe(true)
  expect(cancelled(new Error('cancelled'))).toBe(true)
  expect(cancelled(new WalletError('not-found'))).toBe(false)
  expect(cancelled(new Error('denied'))).toBe(false)
})

test('a wallet refusal with only its code shows as copy; one with its own message keeps it', async () => {
  expect(text(new WalletError('not-found'))).toBe('This wallet doesn\'t hold a key this chain allows.')
  expect(text(new WalletError('out-of-scope'))).toBe('The wallet refused: that isn\'t what it was asked to sign.')
  expect(text(new WalletError('revoked'))).toBe('The wallet\'s permission was withdrawn. Try again.')
  expect(text(new WalletError('unavailable'))).toBe('The wallet isn\'t reachable. Is its window open?')
  expect(cancelled(new WalletError('denied'))).toBe(true) // shown as nothing
  expect(text(new WalletError('unavailable', 'the wallet window was blocked'))).toBe('the wallet window was blocked')
  expect(text(new Error('nonce used'))).toBe('nonce used')
  // this browser holding none of the chain's keys: the grant's refusal, as the card shows it
  const none = browserWallet({ list: async () => [], resolve: async () => { throw new Error('not held') } })
  const e = await none.grant(request([privateKeyToAccount(generatePrivateKey()).address])).catch((e) => e)
  expect(cancelled(e)).toBe(false)
  expect(text(e)).toBe('This wallet doesn\'t hold a key this chain allows.')
})

conformance('manual', async () => {
  const acct = privateKeyToAccount(generatePrivateKey())
  let next: 'approve' | 'deny' = 'approve'
  return {
    held: acct.address,
    answer: (a) => { next = a },
    wallet: manualWallet({
      keys: async () => [{ address: acct.address }],
      // the user picks the held key (outside the request: the wallet refuses it), or closes the chooser
      choose: async () => (next === 'approve' ? acct.address : undefined),
      paste: async (_key, p) => acct.signTypedData(p.typedData as never),
    }),
  }
})

conformance('browser', async () => {
  const acct = privateKeyToAccount(generatePrivateKey())
  const w = browserWallet(store(acct), undefined, acct.address)
  let next: 'approve' | 'deny' = 'approve'
  return {
    held: acct.address,
    answer: (a) => { next = a },
    // this browser grants without asking (consent is the passphrase, at signing): a denial is the user's, before it
    wallet: { keys: () => w.keys(), grant: (r) => (next === 'deny' ? Promise.reject(new WalletError('denied')) : w.grant(r)) },
  }
})
