// The one current key (plan 53, ADR-0049): which key, in which wallet, signs everything the app sends and reads.
import type { Address } from 'viem'
import type { Sessions, SigningSession } from '@mychain/signer'

/** What the app asks a wallet for its current key: chain-wide (every chain, any contract, deploys) on mychain's chainId. */
export const CURRENT_SCOPE = { chain: '*', chainId: 31337, contract: '*', deploy: true } as const
export type KeyPick = { wallet: string; key: Address }
/** A key the Current key picker and the Sign in chooser offer: `wallet` holds it, `label` that wallet's name. */
export type PickerKey = KeyPick & { label: string }

/** The keys known to be held on this device: This browser's (`held`, wallet `local`), then each popup wallet's as read. */
export const knownKeys = (held: Address[], walletKeys: Record<string, Address[]>, local: string, labelOf: (id: string) => string): PickerKey[] =>
  [...held.map((key) => ({ wallet: local, key })), ...Object.entries(walletKeys).flatMap(([wallet, ks]) => ks.map((key) => ({ wallet, key })))]
    .map((k) => ({ ...k, label: labelOf(k.wallet) }))

/**
 * Choosing the current key over `sessions`. `local` is This browser's wallet id: its keys unlock (`unlock`, the passphrase)
 * before they're chosen, and one that locks later (`isOpen` false) drops the session, so reads stop with SignInNeeded until
 * Sign in. Choosing This browser's key is the consent for its chain-wide grant; a popup wallet confirms on its own screen.
 */
export function currentKey(d: { sessions: Sessions; local: string; prime(id: string): void; unlock(a: Address): Promise<void>; isOpen(a: Address): Promise<boolean> }) {
  const take = (p: KeyPick) => d.sessions.choose(p.wallet, { ...CURRENT_SCOPE, purpose: 'Use this key', keys: [p.key] })
  return {
    /** call synchronously in the click (Sign in chooses the current key again): a popup wallet is primed before any await. A refusal keeps the session there was. */
    choose(p: KeyPick): Promise<SigningSession> {
      d.prime(p.wallet)
      return (p.wallet === d.local ? d.unlock(p.key) : Promise.resolve()).then(() => take(p))
    },
    /** This browser's key `a` as the current key without asking: chosen when open (true), else signed out until Sign in (false) */
    async resume(a: Address): Promise<boolean> {
      if (await d.isOpen(a)) return !!await take({ wallet: d.local, key: a })
      d.sessions.clear()
      return false
    },
    /** after a lock: a This browser session whose key no longer signs without asking is dropped */
    async locked() {
      const s = d.sessions.current()
      if (s?.wallet === d.local && !(await d.isOpen(s.key)) && d.sessions.current() === s) d.sessions.clear()
    },
  }
}
