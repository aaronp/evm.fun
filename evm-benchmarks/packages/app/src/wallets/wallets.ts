// Who signs identity actions: this browser (the app's own key store), a wallet at a URL (in a popup), or copy and paste.
import type { Address, Hex } from 'viem'
import { inScope, WalletError, type GrantRequest, type KeyInfo, type Payload, type Wallet } from '@mychain/signer'
import { localWallet, type KeyStore, type LocalPolicy } from '@mychain/wallet-local'
import { popupLink, windowWallet } from '@mychain/wallet-window'

export type WalletChoice = { kind: 'browser' } | { kind: 'window'; url: string } | { kind: 'manual' }
const KEY = 'mychain.wallet'
const BROWSER: WalletChoice = { kind: 'browser' }
const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase()

/** An http(s) URL, else undefined. */
export const walletUrl = (raw: string): string | undefined => {
  try { const u = new URL(raw.trim()); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined } catch { return undefined }
}

/** The saved choice; none, unreadable or malformed: this browser. */
export function loadChoice(): WalletChoice {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<{ kind: string; url: unknown }> | null
    if (c?.kind === 'browser' || c?.kind === 'manual') return { kind: c.kind }
    if (c?.kind === 'window' && typeof c.url === 'string' && walletUrl(c.url) === c.url) return { kind: 'window', url: c.url }
  } catch {}
  return BROWSER
}

export function saveChoice(c: WalletChoice): void {
  try { localStorage.setItem(KEY, JSON.stringify(c)) } catch {}
}

/**
 * The app's key store as a wallet: each grant takes the first key of the request it holds (`me` first), signing in
 * wallet mode without asking (the key store asks for the passphrase). `confirm` is never asked under that policy.
 */
export function browserWallet(keys: KeyStore, confirm: LocalPolicy['confirm'] = async () => false, me?: Address): Wallet {
  return localWallet(keys, {
    decide: async (_r, held) => ({ key: held.find((k) => same(k, me)) ?? held[0]!, mode: 'wallet', policy: 'auto' }),
    confirm,
  })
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

/** A wallet; `prime`, when there, must run synchronously in the click that leads to signing (a window wallet's popup). */
export type AppWallet = Wallet & { prime?(): void }

/** The wallet for choice `c`. */
export function walletFor(c: WalletChoice, deps: { keys: KeyStore; me?: Address; manual: ManualUi; confirm?: LocalPolicy['confirm'] }): AppWallet {
  if (c.kind === 'window') { const open = popupLink(c.url); return Object.assign(windowWallet(open), { prime: open.prime }) }
  return c.kind === 'manual' ? manualWallet(deps.manual)
    : browserWallet(deps.keys, deps.confirm, deps.me)
}
