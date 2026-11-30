// The wallets that sign identity actions, by id: this browser (the app's own key store) and the simple wallet (in a popup).
import type { Address } from 'viem'
import { createWallets, type Wallet, type Wallets } from '@mychain/signer'
import { localWallet, type KeyVault, type LocalKeys, type LocalPolicy } from '@mychain/wallet-local'
import { popupLink, windowWallet } from '@mychain/wallet-window'

const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase()
/** the app's own key store's wallet id */
export const THIS_BROWSER = 'this-browser'

/**
 * The app's key store as a wallet: each grant takes the first key of the request it holds (`me()`, read at the grant,
 * first), signing in wallet mode without asking (the key store asks for the passphrase). `confirm` is never asked under
 * that policy. `local`: its Generate and Import screens (null: closed) and key labels; each new key is told to `onAdded`.
 */
export function browserWallet(keys: KeyVault, confirm: LocalPolicy['confirm'] = async () => false, me: () => Address | undefined = () => undefined,
  local: LocalKeys = {}, onAdded?: (a: Address) => void): Wallet {
  const tell = (a: Address | null) => { if (a) onAdded?.(a); return a }
  const { generate, import: importKey, label } = local
  const w = localWallet(keys, {
    decide: async (_r, held) => ({ key: held.find((k) => same(k, me())) ?? held[0]!, mode: 'wallet', policy: 'auto' }),
    confirm,
  }, undefined, {
    generate: generate && (async () => tell(await generate())),
    import: importKey && (async () => tell(await importKey())),
    label,
  })
  // built once: a grant remembered for another key mustn't outlast a switch of `me`, so a request listing `me` asks for it alone
  return { ...w, grant: (r) => { const m = r.keys.filter((k) => same(k, me())); return w.grant(m.length ? { ...r, keys: m } : r) } }
}

/**
 * The app's wallets by id: this browser (with `local`'s Generate and Import, each new key told to `onAdded`) and
 * the simple wallet (a popup at `simpleUrl`, offering Generate and Import). Built once: `me` is read at each grant.
 * `prime(id)`, called synchronously in a click before any await, opens that wallet's popup when it has one; `connects(id)`:
 * it has one (its keys are read after a Connect, primed in the click).
 */
export function appWallets(d: { keys: KeyVault; me(): Address | undefined; simpleUrl: string; local?: LocalKeys; onAdded?(a: Address): void }):
  { wallets: Wallets; prime(id: string): void; connects(id: string): boolean } {
  const wallets = createWallets()
  const primes = new Map<string, () => void>()
  wallets.register(THIS_BROWSER, browserWallet(d.keys, undefined, d.me, d.local, d.onAdded), 'This browser')
  const open = popupLink(d.simpleUrl)
  wallets.register('simple-wallet', windowWallet(open, { generator: ['secp256k1'], store: true }), 'Simple wallet')
  primes.set('simple-wallet', open.prime)
  return { wallets, prime: (id) => primes.get(id)?.(), connects: (id) => primes.has(id) }
}
