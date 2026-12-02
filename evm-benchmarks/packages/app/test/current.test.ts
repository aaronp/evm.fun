// The current key (plan 53): one session over the app's wallets; choosing primes a popup wallet in the click and unlocks
// This browser's key; Sign in chooses it again; a This browser key that locks drops the session (Sign in).
import { describe, expect, test } from 'bun:test'
import type { Address } from 'viem'
import { WalletError, createSessions, createWallets } from '@mychain/signer'
import { memoryWallet } from '@mychain/signer/memory'
import { CURRENT_SCOPE, currentKey } from '../src/keys/current'

const setup = () => {
  const here = memoryWallet(), popup = memoryWallet()
  const wallets = createWallets()
  wallets.register('this-browser', here.wallet, 'This browser')
  wallets.register('simple-wallet', popup.wallet, 'Simple wallet')
  const sessions = createSessions(wallets)
  const log: string[] = []
  const open = new Set<string>()
  const c = currentKey({
    sessions, local: 'this-browser',
    prime: (id) => log.push(`prime ${id}`),
    unlock: async (a) => { log.push(`unlock ${a}`); open.add(a) },
    isOpen: async (a) => open.has(a),
  })
  return { here: here.held, popup: popup.held, sessions, log, open, c }
}

describe('current key', () => {
  test('asks chain-wide, on every chain, deploys included', () => {
    expect(CURRENT_SCOPE).toEqual({ chain: '*', chainId: 31337, contract: '*', deploy: true })
  })

  test('choosing a popup wallet\'s key primes it synchronously, in the click; This browser\'s unlocks first', async () => {
    const t = setup()
    const p = t.c.choose({ wallet: 'simple-wallet', key: t.popup })
    expect(t.log).toEqual(['prime simple-wallet']) // before any await
    expect((await p).key).toBe(t.popup)
    expect(t.sessions.current()?.wallet).toBe('simple-wallet')
    await t.c.choose({ wallet: 'this-browser', key: t.here })
    expect(t.log).toEqual(['prime simple-wallet', 'prime this-browser', `unlock ${t.here}`])
    expect(t.sessions.current()?.key).toBe(t.here)
  })

  test('switching keys: the current session follows, its old grant dropped', async () => {
    const t = setup()
    const first = await t.c.choose({ wallet: 'this-browser', key: t.here })
    await t.c.choose({ wallet: 'simple-wallet', key: t.popup })
    expect(t.sessions.current()?.key).toBe(t.popup)
    await Bun.sleep(0)
    await expect(first.account.signMessage({ message: 'x' })).rejects.toThrow()
  })

  test('a This browser key that locks drops the session; Sign in chooses it again (unlocking)', async () => {
    const t = setup()
    await t.c.choose({ wallet: 'this-browser', key: t.here })
    await t.c.locked() // still open: kept
    expect(t.sessions.current()?.key).toBe(t.here)
    t.open.clear()
    await t.c.locked()
    expect(t.sessions.current()).toBeUndefined()
    t.log.length = 0
    await t.c.choose({ wallet: 'this-browser', key: t.here }) // Sign in
    expect(t.log).toEqual(['prime this-browser', `unlock ${t.here}`])
    expect(t.sessions.current()?.key).toBe(t.here)
  })

  test('a lock leaves another wallet\'s session alone', async () => {
    const t = setup()
    await t.c.choose({ wallet: 'simple-wallet', key: t.popup })
    await t.c.locked()
    expect(t.sessions.current()?.key).toBe(t.popup)
  })

  test('resume (no click): an open This browser key becomes current without asking; a locked one waits for Sign in', async () => {
    const t = setup()
    expect(await t.c.resume(t.here)).toBe(false)
    expect(t.sessions.current()).toBeUndefined()
    t.open.add(t.here)
    expect(await t.c.resume(t.here)).toBe(true) // the app bumps `signins` on it, so reads that ran before the session re-run
    expect(t.sessions.current()?.key).toBe(t.here)
    expect(t.log).toEqual([])
  })

  test('a refused choice keeps the session there was', async () => {
    const t = setup()
    await t.c.choose({ wallet: 'this-browser', key: t.here })
    await expect(t.c.choose({ wallet: 'simple-wallet', key: '0x0000000000000000000000000000000000000001' as Address })).rejects.toMatchObject({ code: 'not-found' })
    expect(t.sessions.current()?.key).toBe(t.here)
  })
})

test('a popup wallet that closes clears the current session (Sign in shows); choosing its key again works', async () => {
  const popup = memoryWallet()
  let closed = false
  const wallets = createWallets()
  wallets.register('simple-wallet', { ...popup.wallet, grant: async (r) => {
    const g = await popup.wallet.grant(r)
    return { ...g, signer: () => ({ key: g.key, sign: (p, why) => (closed ? Promise.reject(new WalletError('unavailable')) : g.signer().sign(p, why)) }) }
  } }, 'Simple wallet')
  const sessions = createSessions(wallets)
  const changes: unknown[] = []
  sessions.onChange((s) => changes.push(s?.key))
  const c = currentKey({ sessions, local: 'this-browser', prime: () => {}, unlock: async () => {}, isOpen: async () => true })
  const s = await c.choose({ wallet: 'simple-wallet', key: popup.held })
  closed = true
  await expect(s.account.signTypedData({ domain: { chainId: 31337 }, types: { A: [{ name: 'x', type: 'uint256' }] }, primaryType: 'A', message: { x: 1n } })).rejects.toBeInstanceOf(WalletError)
  expect(sessions.current()).toBeUndefined() // the app's signedIn follows onChange: false, so Sign in shows
  expect(changes).toEqual([popup.held, undefined])
  closed = false
  await c.choose({ wallet: 'simple-wallet', key: popup.held })
  expect(sessions.current()?.key).toBe(popup.held)
})
