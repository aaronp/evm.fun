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

const NAMES = 'evmb-wallet-names'
/** The names given on this device, by wallet id ({} when none, junk, or localStorage is unavailable). */
function names(): Record<string, string> {
  try { const v = JSON.parse(localStorage.getItem(NAMES) ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} }
}

/**
 * The app's wallets by id: this browser (with `local`'s Generate and Import, each new key told to `onAdded`) and
 * the simple wallet (a popup at `simpleUrl`, offering Generate and Import). Built once: `me` is read at each grant.
 * `prime(id)`, called synchronously in a click before any await, opens that wallet's popup when it has one; `connects(id)`:
 * it has one (its keys are read after a Connect, primed in the click). Each is listed under the name given on this
 * device, else its own; `rename(id, name)` keeps the name here (blank: its own again) and re-registers it in place.
 */
export function appWallets(d: { keys: KeyVault; me(): Address | undefined; simpleUrl: string; local?: LocalKeys; onAdded?(a: Address): void }):
  { wallets: Wallets; prime(id: string): void; connects(id: string): boolean; rename(id: string, name: string): void } {
  const wallets = createWallets()
  const primes = new Map<string, () => void>()
  const own = new Map<string, string>()
  const given = names()
  const register = (id: string, w: Wallet, label: string) => { own.set(id, label); wallets.register(id, w, typeof given[id] === 'string' && given[id].trim() ? given[id] : label) }
  register(THIS_BROWSER, browserWallet(d.keys, undefined, d.me, d.local, d.onAdded), 'This browser')
  const open = popupLink(d.simpleUrl)
  register('simple-wallet', windowWallet(open, { generator: ['secp256k1'], store: true }), 'Simple wallet')
  primes.set('simple-wallet', open.prime)
  const rename = (id: string, name: string) => {
    const f = wallets.get(id)
    if (!f.ok) return
    const n = name.trim()
    wallets.register(id, f.wallet, n || own.get(id) || id)
    try {
      const all = names()
      if (n) all[id] = n; else delete all[id]
      localStorage.setItem(NAMES, JSON.stringify(all))
    } catch { /* private mode: named for this session only */ }
  }
  return { wallets, prime: (id) => primes.get(id)?.(), connects: (id) => primes.has(id), rename }
}
