// The wallets that sign identity actions, by id: this browser (the app's own key store), copy and paste, and the simple wallet (in a popup).
import type { Address, Hex } from 'viem'
import { createWallets, inScope, WalletError, type GrantRequest, type KeyInfo, type Payload, type Wallet, type Wallets } from '@mychain/signer'
import { localWallet, type KeyVault, type LocalKeys, type LocalPolicy } from '@mychain/wallet-local'
import { popupLink, windowWallet } from '@mychain/wallet-window'

const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase()
/** the app's own key store's wallet id */
export const THIS_BROWSER = 'this-browser'

/**
 * The app's key store as a wallet: each grant takes the first key of the request it holds (`me()`, read at the grant,
 * first), signing in wallet mode without asking (the key store asks for the passphrase). `confirm` is never asked under
 * that policy. `local`: its Generate and Import (Import's screen is `local.importUi`); each new key is told to `onAdded`.
 */
export function browserWallet(keys: KeyVault, confirm: LocalPolicy['confirm'] = async () => false, me: () => Address | undefined = () => undefined,
  local: LocalKeys = {}, onAdded?: (a: Address) => void): Wallet {
  const tell = (a: Address) => { onAdded?.(a); return a }
  const { generate, importKey, importUi } = local
  const w = localWallet(keys, {
    decide: async (_r, held) => ({ key: held.find((k) => same(k, me())) ?? held[0]!, mode: 'wallet', policy: 'auto' }),
    confirm,
  }, undefined, {
    generate: generate && (async () => tell(await generate())),
    import: importKey && importUi && (async () => { const k = await importUi(); return k && tell(await importKey(k)) }),
  })
  // built once: a grant remembered for another key mustn't outlast a switch of `me`, so a request listing `me` asks for it alone
  return { ...w, grant: (r) => { const m = r.keys.filter((k) => same(k, me())); return w.grant(m.length ? { ...r, keys: m } : r) } }
}

export type ManualUi = {
  /** The key to sign with, one of `r.keys`; undefined: the user closed the chooser. */
  choose(r: GrantRequest): Promise<Address | undefined>
  /** `key`'s signature of `p`, pasted and checked as `key`'s; undefined: the user closed the dialog. */
  paste(key: Address, p: Payload, purpose: string): Promise<Hex | undefined>
  /** keys it knows of (none: they live outside) */
  keys?(): Promise<KeyInfo[]>
}

/** Copy and paste: the user picks one of the request's keys, then signs each payload outside and pastes the signature. */
export function manualWallet(ui: ManualUi): Wallet {
  return {
    keys: async () => (await ui.keys?.()) ?? [],
    async grant(r) {
      const address = await ui.choose(r)
      if (!address) throw new WalletError('denied')
      if (!r.keys.some((k) => same(k, address))) throw new WalletError('not-found')
      const { purpose: _p, keys: _k, origin: _o, ...scope } = r
      const key: KeyInfo = { address }
      let revoked = false
      return {
        key, scope, mode: 'wallet',
        revoke: async () => { revoked = true },
        signer: () => ({
          key,
          async sign(p, purpose) {
            if (revoked) throw new WalletError('revoked')
            if (!inScope(scope, 'wallet', p)) throw new WalletError('out-of-scope')
            const sig = await ui.paste(address, p, purpose)
            if (!sig) throw new WalletError('denied')
            return sig
          },
        }),
      }
    },
  }
}

/**
 * The app's wallets by id: this browser (with `local`'s Generate and Import, each new key told to `onAdded`), copy and
 * paste, and the simple wallet (a popup at `simpleUrl`, offering Generate and Import). Built once: `me` is read at each grant.
 * `prime(id)`, called synchronously in a click before any await, opens that wallet's popup when it has one; `connects(id)`:
 * it has one (its keys are read after a Connect, primed in the click).
 */
export function appWallets(d: { keys: KeyVault; me(): Address | undefined; manual: ManualUi; simpleUrl: string; local?: LocalKeys; onAdded?(a: Address): void }):
  { wallets: Wallets; prime(id: string): void; connects(id: string): boolean } {
  const wallets = createWallets()
  const primes = new Map<string, () => void>()
  wallets.register(THIS_BROWSER, browserWallet(d.keys, undefined, d.me, d.local, d.onAdded), 'This browser')
  wallets.register('manual', manualWallet(d.manual), 'Copy and paste')
  const open = popupLink(d.simpleUrl)
  wallets.register('simple-wallet', windowWallet(open, { generator: ['secp256k1'], store: true }), 'Simple wallet')
  primes.set('simple-wallet', open.prime)
  return { wallets, prime: (id) => primes.get(id)?.(), connects: (id) => primes.has(id) }
}
