import { useContext, useEffect, useState } from 'react'
import type { Address } from 'viem'
import { OLD_CHAIN, type IdentityView, type KeyGroupView, type KeyView } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import { plural } from '../chains/view'
import { labelOf } from '../contracts/view'
import { Modal } from '../shell/Modal'
import { keyGroupError } from '../keygroups/view'
import { Ctx, cancelled, isSignInCopy, text } from '../state'
import { C, FONT, R, S, short } from '../theme'
import { SignWith, chosen, type WalletOption } from '../wallets/SignWith'

export const card = { display: 'flex', flexDirection: 'column', gap: 16, padding: 24, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 } as const
export const h3 = (t: string) => <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t}</h3>
export const muted = (t: string) => <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: C.muted }}>{t}</p>
/** `t`, with a Sign in button when it's a read that stopped for sign-in */
export function Stopped({ t }: { t: string }) {
  const s = useContext(Ctx)
  return <>{t}{isSignInCopy(t) && <button type="button" onClick={() => void s?.signIn()} className="hov" style={{ ...small(true), marginLeft: 10 }}>Sign in</button>}</>
}
export const alert = (t: string) => t && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}><Stopped t={t} /></p>
export const row = (i: number) => ({ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 16px', ...(i > 0 && { borderTop: '1px solid #EAECF0' }) } as const)
export const rows = { border: '1px solid #EAECF0', borderRadius: 12, overflow: 'hidden' } as const
export const small = (enabled: boolean) => ({ ...S.secondary(enabled), minHeight: 36, padding: '0 12px', fontSize: 13 })
const chip = { padding: '2px 7px', borderRadius: 6, background: '#ECFDF3', color: '#067647', fontSize: 11, fontWeight: 600 } as const

/** `fn` with a busy flag and its error shown as `copy(e)` (a cancelled passphrase shows nothing). */
export function useRun(copy: (e: unknown) => string = text) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (fn: () => Promise<void>, done = () => {}) => {
    setBusy(true)
    setError('')
    fn().then(done, (e) => { if (!cancelled(e)) setError(copy(e)) }).finally(() => setBusy(false))
  }
  return { busy, error, setError, run }
}

/**
 * A chain's identity (its `me` keys, profile and sessions): `identity` undefined while read, null when not set up,
 * `'unsupported'` on a chain whose ChainAccess predates sessions. Its
 * admin sets it up (a key's name is edited in Key entries); `onSetup` rejects with the message to show.
 */
export function IdentityCard(p: { identity?: IdentityView | null | 'unsupported'; error?: string; admin: boolean; onSetup(): Promise<void> }) {
  const { busy, error, run } = useRun()
  const v = p.identity === 'unsupported' ? undefined : p.identity
  const on = v?.on
  const ok = p.admin && !busy
  return (
    <section aria-label="Identity" style={card}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {h3('Identity')}
        {muted('Your keys on this chain, so sites can ask you for a session.')}
      </div>
      {p.error ? alert(p.error)
        : p.identity === undefined ? muted('Reading…')
        : p.identity === 'unsupported' ? muted(OLD_CHAIN)
        : on
        ? <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 16, borderRadius: R.lg, background: '#F6FEF9', border: '1px solid #ABEFC6' }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: '#054F31' }}>Identity set up</span>
            <span style={{ fontSize: 13, color: C.text }}>{plural(v!.keys.length, 'key', 'keys')}</span>
          </div>
        : <form onSubmit={(e) => { e.preventDefault(); if (ok) run(p.onSetup) }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <button type="submit" disabled={!ok} aria-busy={busy} style={S.primary(ok)}>Set up identity</button>
            {!p.admin && <span style={{ fontSize: 13, color: C.muted }}>Only the chain’s admin can set up identity.</span>}
          </form>}
      {alert(error)}
    </section>
  )
}

export const loseAccess = (chain: string) => `This device will lose access to ${chain}. Remove its key?`
/** Removing this device's own key: the confirm's text, and what confirming does. */
export const stopsApproving = (chain: string) => `This device's key will stop approving sessions on ${chain}. Remove it?`
/** `groupAdmin`: the chain's admin is the `me` group, so removing the key loses chain access; unknown (undefined) warns as if it is. */
export const ownKeyConfirm = (chain: string, me: Address, onRemove: (key: Address) => Promise<void>, groupAdmin?: boolean) =>
  ({ intro: groupAdmin === false ? stopsApproving(chain) : loseAccess(chain), onConfirm: () => onRemove(me) })

/** A wallet's keys that aren't on the chain already (`onChain`: its `me` keys), in the wallet's order. */
export const addable = (held: KeyInfo[], onChain: { key: Address }[]) => held.filter((k) => !onChain.some((x) => x.key.toLowerCase() === k.address.toLowerCase()))

/** The key preselected: `prefer` when `keys` holds it, else the first ('' = none). */
export const defaultKey = (keys: KeyInfo[], prefer?: Address) =>
  (keys.find((k) => k.address.toLowerCase() === prefer?.toLowerCase()) ?? keys[0])?.address ?? ''

export const noKeys = (wallet: string) => `${wallet} has no keys yet — create one there, or paste an address.`

type KeyFields = {
  wallets: WalletOption[]; wallet?: string; held?: { keys?: KeyInfo[]; error?: string }
  name: string; picked: string; paste: string
  onName(n: string): void; onWallet(id: string): void; onPick(a: string): void; onPaste(raw: string): void
}

/**
 * Add key's form: its name, the wallet that holds it (`wallet`, one of `wallets`), then one of that wallet's keys
 * (`held`: undefined while read) or a pasted address. `bare`: the fields only (inside another form, e.g. a Modal's).
 */
export function AddKeyForm(p: KeyFields & { canAdd: boolean; onAdd(): void; bare?: boolean }) {
  const label = p.wallets.find((w) => w.id === p.wallet)?.label ?? p.wallet
  const keys = p.held?.keys
  const Wrap = p.bare ? 'div' : 'form'
  return (
    <Wrap onSubmit={p.bare ? undefined : (e) => { e.preventDefault(); if (p.canAdd) p.onAdd() }} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ ...S.label, flex: '0 1 160px' }}>Name
          <input type="text" value={p.name} onChange={(e) => p.onName(e.target.value)} placeholder="e.g. Phone" style={S.input} />
        </label>
        <label style={{ ...S.label, flex: '0 1 200px' }}>Wallet
          <select value={p.wallet} onChange={(e) => p.onWallet(e.target.value)} style={S.input}>
            {p.wallets.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </label>
        {keys?.length ? <label style={{ ...S.label, flex: '1 1 240px' }}>Key
          <select value={p.picked} onChange={(e) => p.onPick(e.target.value)} style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }}>
            {keys.map((k) => <option key={k.address} value={k.address}>{k.label ? `${k.label} · ${short(k.address)}` : k.address}</option>)}
          </select>
        </label> : null}
      </div>
      {p.held?.error ? alert(p.held.error) : !keys ? muted('Reading the wallet’s keys…') : keys.length === 0 && muted(noKeys(label ?? 'This wallet'))}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ ...S.label, flex: '1 1 240px' }}>or paste an address
          <input type="text" value={p.paste} onChange={(e) => p.onPaste(e.target.value)} placeholder="An address or public key" spellCheck={false} style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }} />
        </label>
        {!p.bare && <button type="submit" disabled={!p.canAdd} style={S.primary(p.canAdd)}>Add key</button>}
      </div>
    </Wrap>
  )
}

/**
 * The state behind AddKeyForm's fields: the first of `wallets` preselected, a wallet's keys read by `onKeys` in the click
 * that chose it, those already in `onChain` left out. `raw`: the pasted address, else the picked key ('' = none), with its `wallet` ('' for a pasted one);
 * `onEdit` runs on each name or paste edit; `prefer`: the key preselected when the wallet holds it; `start`: the wallet chosen, or a paste, at first.
 */
export function useKeyPicker(wallets: WalletOption[], onKeys: (wallet: string) => Promise<KeyInfo[]>, onChain: { key: Address }[], onEdit = () => {}, prefer?: Address,
  start?: { wallet?: string; paste?: string; keys?: KeyInfo[] }) {
  const [name, setName] = useState('')
  const [paste, setPaste] = useState(start?.paste ?? '')
  const [pick, setPicked] = useState('')
  const [wallet, setWallet] = useState(start?.wallet ?? wallets[0]?.id)
  // `start.keys`: the starting wallet's keys as already known (a popup wallet's, which can't be read outside a click)
  const [held, setHeld] = useState<{ id: string; keys?: KeyInfo[]; error?: string } | undefined>(() => (start?.keys && start.wallet ? { id: start.wallet, keys: start.keys } : undefined))
  // `id`'s keys; called in the click that chose it (a popup wallet opens then)
  const load = (id: string) => {
    setHeld({ id })
    setPicked('')
    const still = (h?: { id: string }) => h?.id === id
    onKeys(id).then((keys) => setHeld((h) => (still(h) ? { id, keys } : h)),
      (e) => setHeld((h) => (still(h) ? { id, error: text(e) } : h)))
  }
  // ponytail: reads the starting wallet's keys on mount, outside a click: safe only while it needs no popup (this-browser is registered first; a Register prefill starts only on this-browser)
  useEffect(() => { if (wallet && !start?.keys) load(wallet) }, [])
  // the wallet's keys not already on the chain (all already on it: the no-keys copy)
  const shown = held && held.id === wallet ? { ...held, keys: held.keys && addable(held.keys, onChain) } : undefined
  const picked = pick || defaultKey(shown?.keys ?? [], prefer) // `prefer` if the wallet holds it, else the first new one, until one is picked
  const fields: KeyFields = {
    wallets, wallet, held: shown, name, picked, paste,
    onName: (n) => { setName(n); onEdit() }, onWallet: (id) => { setWallet(id); load(id) }, onPick: setPicked,
    onPaste: (r) => { setPaste(r); onEdit() },
  }
  return { fields, name: name.trim(), ...pickedKey(paste, picked, wallet), reset: () => { setName(''); setPaste('') } }
}

/** The key to add: a pasted address (recorded under no wallet, `''`) else the picked key under `wallet`. */
export const pickedKey = (paste: string, picked: string, wallet?: string) => paste.trim() ? { raw: paste.trim(), wallet: '' } : { raw: picked, wallet }

/** A bad pasted key's refusal as copy, else `copy(e)`. */
export const addKeyError = (e: unknown, copy: (e: unknown) => string = text) => (text(e) === 'bad key' ? 'That isn’t an address or public key.' : copy(e))

/**
 * The You page's keys on chain `chain` (its `me` KeyGroup): `identity` undefined until read (`onLoad` reads it, which
 * may ask for the passphrase), null when not set up. Add key and Remove are signed through the wallet chosen in Sign
 * with (`signers`: the wallets holding one of the chain's keys), which picks one of its keys; Remove of this device's own
 * key asks first, and the last key can't be removed. Add key records the key under the wallet chosen in its form (one of
 * `wallets`, the first preselected), whose keys `onKeys` reads (primed in the click). `onAdd`/`onRemove` reject with
 * the message to show (a wallet without one of the keys: the workspace's refusal).
 * `group`: another of the chain's key groups instead (its keys shown; `signers` then its members' wallets); Remove of
 * this device's key asks only in `me`, and `onRemoveGroup` (asked first) unlists it. `walletLabel`: a key's Wallet column.
 */
export function ChainKeysCard(p: {
  chain: string; identity?: IdentityView | null | 'unsupported'; error?: string; me?: Address; onLoad?(): void
  signers?: WalletOption[]; wallets: WalletOption[]; onKeys(wallet: string): Promise<KeyInfo[]>
  onAdd(raw: string, name: string, keyWallet: string, signWith?: string): Promise<void>; onRemove(key: Address, signWith?: string): Promise<void>
  group?: KeyGroupView; walletLabel?(k: KeyView): string; onRemoveGroup?(): Promise<void>
}) {
  const [by, setBy] = useState<string>()
  const [confirm, setConfirm] = useState<'key' | 'group'>()
  const { busy, error, setError, run } = useRun((e) => addKeyError(e, keyGroupError))
  const signers = p.signers ?? []
  const signWith = chosen(signers, by)
  const g = p.group
  const keys = g?.keys ?? ((p.identity !== 'unsupported' && p.identity?.keys) || [])
  const pickKey = useKeyPicker(p.wallets, p.onKeys, keys, () => setError(''))
  const mine = (a: string) => a.toLowerCase() === p.me?.toLowerCase()
  const canAdd = !busy && pickKey.wallet !== undefined && pickKey.name !== '' && pickKey.raw !== ''
  const add = () => run(() => p.onAdd(pickKey.raw, pickKey.name, pickKey.wallet!, signWith), pickKey.reset)
  const remove = (key: Address) => p.onRemove(key, signWith)
  const title = g ? `Key group ${labelOf([g], g.name)}` : `Your keys on ${p.chain}`
  const last = 'A key group needs at least one key.'
  return (
    <section aria-label={title} style={{ ...card, padding: 20, gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{title}</h3>
        <SignWith options={signers} value={signWith} onChange={setBy} />
      </div>
      {p.error ? alert(p.error)
        : g ? null
        : p.identity === undefined ? (p.onLoad ? <div><button type="button" onClick={p.onLoad} className="hov" style={S.secondary()}>Show keys</button></div> : muted('Reading…'))
        : p.identity === null ? muted(`Identity isn’t set up on ${p.chain}. Set it up on the chain’s page.`)
        : p.identity === 'unsupported' ? muted(OLD_CHAIN)
        : muted('These keys can approve sessions for sites on this chain.')}
      {!p.error && (g || (p.identity && p.identity !== 'unsupported')) && <>
            <div style={rows}>
              {keys.map((k, i) => (
                <div key={k.key} style={row(i)}>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 14, ...(k.registered === false ? { color: C.muted } : { fontWeight: 600 }) }}>{k.name}</span>
                    <span title={k.key} style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{short(k.key)}</span>
                  </span>
                  {p.walletLabel && <span style={{ fontSize: 13, color: C.muted }}>{p.walletLabel(k)}</span>}
                  {mine(k.key) && <span style={chip}>This device</span>}
                  <button type="button" disabled={busy || keys.length === 1} onClick={() => (mine(k.key) && (!g || g.name === 'me') ? setConfirm('key') : run(() => remove(k.key)))}
                    title={keys.length === 1 ? last : undefined} aria-label={`Remove ${k.name}`} className="hov" style={small(!busy && keys.length > 1)}>Remove</button>
                </div>
              ))}
            </div>
            <AddKeyForm {...pickKey.fields} canAdd={canAdd} onAdd={add} />
            {g && p.onRemoveGroup && <div><button type="button" disabled={busy} onClick={() => setConfirm('group')} className="hov" style={small(!busy)}>Remove group</button></div>}
          </>}
      {alert(error)}
      {confirm === 'key' && p.me && (
        <Modal title="Remove this device’s key?" intro={ownKeyConfirm(p.chain, p.me, remove).intro}
          cancelLabel="Keep it" confirmLabel="Remove" canConfirm={!busy} canClose={!busy} error={error} onConfirm={() => run(ownKeyConfirm(p.chain, p.me!, remove).onConfirm, () => setConfirm(undefined))} onClose={() => setConfirm(undefined)} />
      )}
      {confirm === 'group' && g && p.onRemoveGroup && (
        <Modal title={`Remove key group ${labelOf([g], g.name)}?`} intro={`It’s unlisted from ${p.chain}; its contract stays on the chain.`}
          cancelLabel="Keep it" confirmLabel="Remove group" canConfirm={!busy} canClose={!busy} error={error} onConfirm={() => run(p.onRemoveGroup!, () => setConfirm(undefined))} onClose={() => setConfirm(undefined)} />
      )}
    </section>
  )
}
