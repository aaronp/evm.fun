import { useState } from 'react'
import type { Address, Hex } from 'viem'
import { OLD_CHAIN, type IdentityView, type PendingAction } from '@evmb/workspace'
import { plural } from '../chains/view'
import { Modal } from '../shell/Modal'
import { cancelled, text } from '../state'
import { C, FONT, R, S, short } from '../theme'
import { SignWith, signers, useSign } from './SignDialog'

export const card = { display: 'flex', flexDirection: 'column', gap: 16, padding: 24, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 } as const
export const h3 = (t: string) => <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t}</h3>
export const muted = (t: string) => <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: C.muted }}>{t}</p>
export const alert = (t: string) => t && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}>{t}</p>
export const row = (i: number) => ({ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 16px', ...(i > 0 && { borderTop: '1px solid #EAECF0' }) } as const)
export const rows = { border: '1px solid #EAECF0', borderRadius: 12, overflow: 'hidden' } as const
export const small = (enabled: boolean) => ({ ...S.secondary(enabled), minHeight: 36, padding: '0 12px', fontSize: 13 })
const chip = { padding: '2px 7px', borderRadius: 6, background: '#ECFDF3', color: '#067647', fontSize: 11, fontWeight: 600 } as const
const LOCAL = 'Identity needs a cloud chain.'

/** `fn` with a busy flag and its error shown (a cancelled passphrase shows nothing). */
export function useRun() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (fn: () => Promise<void>, done = () => {}) => {
    setBusy(true)
    setError('')
    fn().then(done, (e) => { if (!cancelled(e)) setError(text(e)) }).finally(() => setBusy(false))
  }
  return { busy, error, setError, run }
}

/**
 * A chain's identity (its `me` keys, profile and sessions): `identity` undefined while read, null when not set up,
 * `'unsupported'` on a chain whose ChainAccess predates sessions. Its
 * admin sets it up with this device's name; `onSetup` rejects with the message to show.
 */
export function IdentityCard(p: { local?: boolean; identity?: IdentityView | null | 'unsupported'; error?: string; admin: boolean; onSetup(deviceName: string): Promise<void> }) {
  const [name, setName] = useState('This browser')
  const { busy, error, run } = useRun()
  const v = p.identity === 'unsupported' ? undefined : p.identity
  const on = v?.on
  const ok = p.admin && !busy && name.trim() !== ''
  return (
    <section aria-label="Identity" style={card}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {h3('Identity')}
        {muted('Your keys on this chain, so sites can ask you for a session.')}
      </div>
      {p.local ? muted(LOCAL)
        : p.error ? alert(p.error)
        : p.identity === undefined ? muted('Reading…')
        : p.identity === 'unsupported' ? muted(OLD_CHAIN)
        : on
        ? <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 16, borderRadius: R.lg, background: '#F6FEF9', border: '1px solid #ABEFC6' }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: '#054F31' }}>Identity set up</span>
            <span style={{ fontSize: 13, color: C.text }}>{plural(v!.keys.length, 'key', 'keys')}</span>
          </div>
        : <form onSubmit={(e) => { e.preventDefault(); if (ok) run(() => p.onSetup(name.trim())) }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {p.admin && <label style={{ ...S.label, flex: '1 1 260px' }}>This device’s name
              <input type="text" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} style={S.input} />
            </label>}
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
export const ownKeyConfirm = (chain: string, me: Address, onRemove: (key: Address) => Promise<unknown>, groupAdmin?: boolean) =>
  ({ intro: groupAdmin === false ? stopsApproving(chain) : loseAccess(chain), onConfirm: () => onRemove(me) })

/**
 * The You page's keys on chain `chain` (its `me` KeyGroup): `identity` undefined until read (`onLoad` reads it, which
 * may ask for the passphrase), null when not set up. One of the keys can Add key and Remove; Remove of this device's
 * own key asks first, and the last key can't be removed. `onAdd`/`onRemove` reject with the message to show.
 * They're signed by the key chosen under Sign with (`signers`: keys this browser holds, `held`, and the others when
 * `groupAdmin`); one this browser doesn't hold resolves to a PendingAction, which opens the sign dialog, sent with `onSubmitSigned`.
 */
export function ChainKeysCard(p: {
  chain: string; local?: boolean; identity?: IdentityView | null | 'unsupported'; error?: string; me?: Address; groupAdmin?: boolean; onLoad?(): void
  held?: Address[]; onAdd(raw: string, name: string, by?: Address): Promise<PendingAction | void>; onRemove(key: Address, by?: Address): Promise<PendingAction | void>
  onSubmitSigned?(p: PendingAction, sig: Hex): Promise<void>
}) {
  const [name, setName] = useState('')
  const [raw, setRaw] = useState('')
  const [confirm, setConfirm] = useState(false)
  const { busy, error, setError, run } = useRun()
  const keys = (p.identity !== 'unsupported' && p.identity?.keys) || []
  const mine = (a: string) => a.toLowerCase() === p.me?.toLowerCase()
  const [chosen, setChosen] = useState<Address>()
  const { sign, dialog } = useSign(p.onSubmitSigned)
  const options = signers(keys, p.held ?? [], p.me, p.groupAdmin && !!p.onSubmitSigned)
  const by = (options.find((o) => o.key === chosen) ?? options[0])?.key
  const member = options.length > 0
  const canAdd = !busy && name.trim() !== '' && raw.trim() !== ''
  const remove = (key: Address) => sign(p.onRemove(key, by))
  const add = () => run(() => sign(p.onAdd(raw.trim(), name.trim(), by).catch((e) => { throw new Error(text(e) === 'bad key' ? 'That isn’t an address or public key.' : text(e)) }), () => { setName(''); setRaw('') }))
  return (
    <section aria-label={`Your keys on ${p.chain}`} style={{ ...card, padding: 20, gap: 12 }}>
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Your keys on {p.chain}</h3>
      {p.local ? muted(LOCAL)
        : p.error ? alert(p.error)
        : p.identity === undefined ? (p.onLoad ? <div><button type="button" onClick={p.onLoad} className="hov" style={S.secondary()}>Show keys</button></div> : muted('Reading…'))
        : p.identity === null ? muted(`Identity isn’t set up on ${p.chain}. Set it up on the chain’s page.`)
        : p.identity === 'unsupported' ? muted(OLD_CHAIN)
        : <>
            {muted('These keys can approve sessions for sites on this chain.')}
            <SignWith options={options} value={by} disabled={busy} onChange={setChosen} />
            <div style={rows}>
              {keys.map((k, i) => (
                <div key={k.key} style={row(i)}>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{k.name}</span>
                    <span title={k.key} style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{short(k.key)}</span>
                  </span>
                  {mine(k.key) && <span style={chip}>This device</span>}
                  {member && <button type="button" disabled={busy || keys.length === 1} onClick={() => (mine(k.key) ? setConfirm(true) : run(() => remove(k.key)))}
                    title={keys.length === 1 ? 'A chain keeps at least one key.' : undefined} aria-label={`Remove ${k.name}`} className="hov" style={small(!busy && keys.length > 1)}>Remove</button>}
                </div>
              ))}
            </div>
            {member && <form onSubmit={(e) => { e.preventDefault(); if (canAdd) add() }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ ...S.label, flex: '0 1 160px' }}>Name
                <input type="text" value={name} onChange={(e) => { setName(e.target.value); setError('') }} placeholder="e.g. Phone" style={S.input} />
              </label>
              <label style={{ ...S.label, flex: '1 1 240px' }}>Public key
                <input type="text" value={raw} onChange={(e) => { setRaw(e.target.value); setError('') }} placeholder="An address or public key" spellCheck={false} style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }} />
              </label>
              <button type="submit" disabled={!canAdd} style={S.primary(canAdd)}>Add key</button>
            </form>}
          </>}
      {alert(error)}
      {confirm && p.me && (
        <Modal title="Remove this device’s key?" intro={ownKeyConfirm(p.chain, p.me, p.onRemove, p.groupAdmin).intro}
          cancelLabel="Keep it" confirmLabel="Remove" canConfirm={!busy} canClose={!busy} error={error} onConfirm={() => run(ownKeyConfirm(p.chain, p.me!, remove, p.groupAdmin).onConfirm, () => setConfirm(false))} onClose={() => setConfirm(false)} />
      )}
      {dialog}
    </section>
  )
}
