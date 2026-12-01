import type { Address, Hex } from 'viem'
import type { LocalAccount } from 'viem/accounts'
import { inScope, signPayload, WalletError, type Grant, type GrantRequest, type KeyInfo, type Payload, type Scope, type KeyGenerator, type KeyStore, type Wallet } from '@mychain/signer'

/** What a key store offers (`@evmb/keys` KeyVault fits). */
export type KeyVault = {
  list(): Promise<Address[]>
  resolve(a: Address, purpose: string): Promise<{ withSigner<A>(fn: (signer: LocalAccount) => Promise<A>): Promise<A> }>
}
export type Decision = { key: Address; mode: Grant['mode']; policy: 'auto' | 'confirm' } | 'deny'
export type LocalPolicy = {
  /** `held`: the keys of `r.keys` this store holds. */
  decide(r: GrantRequest, held: Address[]): Promise<Decision>
  /** Asked before each signature of a `confirm` grant, with the payload of whichever kind (an Action, a transaction, a request). */
  confirm(r: GrantRequest, p: Payload, purpose: string): Promise<boolean>
}

type Stored = { key: Address; mode: Grant['mode']; policy: 'auto' | 'confirm'; scope: Scope }

const lc = (a: string) => a.toLowerCase()
const scopeOf = ({ purpose: _p, keys: _k, origin: _o, ...scope }: GrantRequest): Scope => scope
const sameScope = (a: Scope, b: Scope) => JSON.stringify(norm(a)) === JSON.stringify(norm(b))
const norm = (s: Scope) => [s.chain, s.chainId, s.salt?.toLowerCase(), lc(s.contract), s.deploy === true, s.functions?.map(lc), s.session?.toLowerCase()]

/** Key creation and import, supplied by the host; each runs its own screen and returns the new address, or null when cancelled. Each is offered only when given. */
export type LocalKeys = { generate?(): Promise<Address | null>; import?(): Promise<Address | null>; label?(a: Address): Promise<string | undefined> }

export function localWallet(ks: KeyVault, policy: LocalPolicy, store?: Storage, keys?: LocalKeys): Wallet {
  const memory = new Map<string, string>()
  const read = (k: string) => store ? store.getItem(k) : memory.get(k) ?? null
  const drop = (k: string) => { if (store) store.removeItem(k); else memory.delete(k) }
  // per grant id, shared by every grant and signer issued for it; `latest` is the handle issued last
  const live = new Map<string, { revoked: boolean; latest?: object }>()
  const write = (k: string, v: string) => store ? store.setItem(k, v) : void memory.set(k, v)
  const id = (r: GrantRequest, key: Address) => `${r.origin ?? ''}|${r.chain}|${lc(r.contract)}|${lc(key)}`
  const heldBy = async (keys: Address[]) => { const have = (await ks.list()).map(lc); return keys.filter(k => have.includes(lc(k))) }

  const { generate, import: importKey, label } = keys ?? {}
  const made = async (a: Address | null) => { if (!a) throw new WalletError('denied'); return { address: a } }
  const generator: KeyGenerator | undefined = generate && {
    algorithms: ['secp256k1'],
    async generate({ algorithm }) {
      if (algorithm !== 'secp256k1') throw new WalletError('unavailable')
      return made(await generate())
    },
  }
  const keyStore: KeyStore | undefined = importKey && { async import() { return made(await importKey()) } }

  return {
    ...(generator && { generator }),
    ...(keyStore && { store: keyStore }),
    async keys() {
      return Promise.all((await ks.list()).map(async (address): Promise<KeyInfo> => {
        const l = await label?.(address)
        return typeof l === 'string' ? { address, label: l } : { address }
      }))
    },
    async grant(r) {
      const held = await heldBy(r.keys)
      if (!held.length) throw new WalletError('not-found')
      let d: Stored | undefined
      for (const k of held) {
        const raw = read(id(r, k))
        const s = raw ? JSON.parse(raw) as Stored : undefined
        if (s && sameScope(s.scope, scopeOf(r))) { d = s; break }
      }
      if (!d) {
        const x = await policy.decide(r, held)
        if (x === 'deny') throw new WalletError('denied')
        if (x.mode === 'session' && !r.session) throw new WalletError('denied', 'Session mode needs a Session contract.')
        d = { ...x, scope: scopeOf(r) }
        write(id(r, d.key), JSON.stringify(d))
      }
      const gid = id(r, d.key)
      const { key: address, mode, policy: how, scope } = d
      const key: KeyInfo = { address }
      const state = live.get(gid) ?? { revoked: false }
      live.set(gid, state)
      // revoking an older handle (e.g. one a session dropped while the same grant was handed out again) refuses only that
      // handle; revoking the latest revokes the grant: every handle and signer, and it is forgotten
      const mine = { revoked: false }
      state.latest = mine
      return {
        key, scope, mode,
        async revoke() {
          mine.revoked = true
          if (state.latest !== mine) return
          state.revoked = true; live.delete(gid); drop(gid)
        },
        signer: () => ({
          key,
          async sign(p, purpose) {
            if (state.revoked || mine.revoked) throw new WalletError('revoked')
            if (!inScope(scope, mode, p)) throw new WalletError('out-of-scope')
            if (how === 'confirm' && !await policy.confirm(r, p, purpose)) throw new WalletError('denied')
            const scoped = await ks.resolve(address, purpose)
            return scoped.withSigner(a => signPayload(a, p))
          },
        }),
      }
    },
  }
}
