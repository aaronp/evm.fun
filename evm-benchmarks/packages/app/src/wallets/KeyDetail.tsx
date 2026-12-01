// A This-browser key's detail drawer: its address, protection (Change ▾), key groups, where it's used, and Delete key (confirmed).
import { useEffect, useState, type ReactNode } from 'react'
import type { Address } from 'viem'
import type { KeyGroupView, KeyUse } from '@evmb/workspace'
import type { Mechanism } from '@evmb/keys'
import { ProtectionMenu, useDismiss } from '../keys/GenerateButton'
import { mechanismOfLabel } from '../keys/protection'
import { labelOf } from '../contracts/view'
import { NavLink } from '../shell/NavLink'
import { Drawer } from '../shell/Drawer'
import { Modal } from '../shell/Modal'
import { cancelled, readError, text } from '../state'
import { C, FONT, S, short } from '../theme'
import { protectionCell } from './protectionCell'
import type { KeyRow } from './view'

export const LAST_KEY = 'This browser needs at least one key.'

/** The labels of `chain`'s key groups listing `address`. */
export const groupNames = (groups: KeyGroupView[] | undefined, address: string) =>
  (groups ?? []).filter((g) => g.keys.some((k) => k.key.toLowerCase() === address.toLowerCase())).map((g) => labelOf([g], g.name))

/** The confirm's copy; the groups sentence only when the key is in key groups on `chain`. */
export const confirmText = (address: string, names: string[], chain?: string) =>
  `Delete ${short(address)}? This browser forgets it for good — it can't be recovered, and anything only this key can sign for (for example a chain where it's the only admin) stops working.`
  + (names.length && chain ? ` It's in ${names.join(', ')} on ${chain}.` : '')

function Field(p: { label: string; children: ReactNode }) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>{p.label}</span>
    <div style={{ fontSize: 14, color: C.text, display: 'flex', alignItems: 'flex-start', gap: 8 }}>{p.children}</div>
  </div>
}

/** The confirm for forgetting `address`: Delete runs `onDelete`, then `onDone`; a failure shows in the modal. */
export function DeleteKeyModal(p: { address: Address; groups?: KeyGroupView[]; chain?: string; onDelete(a: Address): Promise<void>; onDone(): void; onClose(): void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const del = () => { setBusy(true); setError(''); p.onDelete(p.address).then(p.onDone, (e) => { setError(text(e)); setBusy(false) }) }
  return <Modal title="Delete key" intro={confirmText(p.address, groupNames(p.groups, p.address), p.chain)} error={error} confirmLabel="Delete" canConfirm={!busy} canClose={!busy}
    onConfirm={del} onClose={p.onClose} />
}

/** `Change ▾`: the three protections, `value` ticked; picking one runs `onPick` (`open`: shown open, for tests). */
export function ChangeProtection(p: { value?: Mechanism; busy: boolean; onPick(m: Mechanism): void; open?: boolean }) {
  const [open, setOpen] = useState(!!p.open)
  const root = useDismiss(open, () => setOpen(false))
  return (
    <div ref={root} style={{ position: 'relative', display: 'inline-flex' }}>
      <button type="button" disabled={p.busy} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} className="hov"
        style={{ ...S.secondary(!p.busy), minHeight: 32, padding: '0 10px', fontSize: 12 }}>Change ▾</button>
      {open && <ProtectionMenu value={p.value} onPick={(m) => { setOpen(false); if (m !== p.value) p.onPick(m) }} />}
    </div>
  )
}

/** Used on's error: signed out as a Sign in copy (the app bar's Sign in re-reads it), else the error's text. */
export const usedOnError = (e: unknown) => readError(e, 'where this key is used')

/** Where key `address` is used: per chain its Key entry (or `not registered`), linked to it, and its key groups (by label), each linked by alias. */
export function UsedOn(p: { address: Address; uses?: KeyUse[]; error?: string }) {
  const sel = p.address.toLowerCase()
  return <Field label="Used on">
    {p.error ? <span style={{ color: C.error }}>{p.error}</span>
      : !p.uses ? <span style={{ color: C.muted }}>Reading…</span>
      : !p.uses.length ? <span style={{ color: C.muted }}>Not used on any chain yet.</span>
      : <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
          {p.uses.map((u) => <li key={u.chain} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <strong style={{ fontWeight: 600 }}>{u.name}</strong>
            <NavLink to={{ s: 'contracts', on: u.chain, app: 'keys', sel }}>{u.entry ? u.entry.name : <span style={{ color: C.muted }}>not registered</span>}</NavLink>
            {u.groups.map((g, i) => <span key={g.address}>{i ? ', ' : '· '}<NavLink to={{ s: 'contracts', on: u.chain, app: 'key-group', item: g.name }}>{g.label || g.name}</NavLink></span>)}
          </li>)}
        </ul>}
  </Field>
}

export function KeyDetail(p: { row: KeyRow; groups?: KeyGroupView[]; chain?: string; canDelete: boolean; onDelete(a: Address): Promise<void>; onClose(): void
  /** encrypt this key again under another protection (its row is re-read after) */
  onReprotect?(a: Address, m: Mechanism): Promise<void>
  /** where this key is used, across this device's chains (re-read when it changes: keep it stable, e.g. memoized per workspace and sign-in) */
  keyUse?(a: Address): Promise<KeyUse[]>
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uses, setUses] = useState<{ uses?: KeyUse[]; error?: string }>({})
  const a = p.row.address
  useEffect(() => {
    if (!p.keyUse) return
    let live = true
    setUses({})
    p.keyUse(a).then((u) => live && setUses({ uses: u }), (e) => live && setUses({ error: usedOnError(e) }))
    return () => { live = false }
  }, [a, p.keyUse])
  const reprotect = (m: Mechanism) => {
    setBusy(true); setError('')
    p.onReprotect!(a, m).catch((e) => { if (!cancelled(e)) setError(text(e)) }).finally(() => setBusy(false))
  }
  const names = groupNames(p.groups, p.row.address)
  return (
    <Drawer title={short(p.row.address)} onClose={p.onClose}>
      <Field label="Address">
        <code style={{ fontFamily: FONT.mono, fontSize: 12, overflowWrap: 'anywhere', flex: 1 }}>{p.row.address}</code>
        <button type="button" aria-label="Copy address" onClick={() => void navigator.clipboard?.writeText(p.row.address).catch(() => {})} className="hov"
          style={{ ...S.secondary(true), minHeight: 32, padding: '0 10px', fontSize: 12, flex: 'none' }}>Copy</button>
      </Field>
      {p.row.label && <Field label="Protection">
        <span style={{ flex: 1 }}>{protectionCell(p.row)}</span>
        {p.onReprotect && <ChangeProtection value={mechanismOfLabel(p.row.label)} busy={busy} onPick={reprotect} />}
      </Field>}
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}>{error}</p>}
      {p.chain && <Field label={`In key groups (${p.chain})`}>{names.length ? names.join(', ') : '—'}</Field>}
      {p.keyUse && <UsedOn address={a} {...uses} />}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" disabled={!p.canDelete} title={p.canDelete ? undefined : LAST_KEY} onClick={() => setAsking(true)} className="hov"
          style={{ ...S.secondary(p.canDelete), color: p.canDelete ? C.error : C.muted, borderColor: p.canDelete ? C.errorBorder : undefined }}>Delete key</button>
        {!p.canDelete && <span style={{ fontSize: 13, color: C.muted }}>{LAST_KEY}</span>}
      </div>
      {asking && <DeleteKeyModal address={p.row.address} groups={p.groups} chain={p.chain} onDelete={p.onDelete} onDone={p.onClose} onClose={() => setAsking(false)} />}
    </Drawer>
  )
}
