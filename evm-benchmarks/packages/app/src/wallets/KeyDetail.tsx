// A This-browser key's detail drawer: its address, protection and key groups, and Delete key (confirmed).
import { useState, type ReactNode } from 'react'
import type { Address } from 'viem'
import type { KeyGroupView } from '@evmb/workspace'
import { Drawer } from '../shell/Drawer'
import { Modal } from '../shell/Modal'
import { text } from '../state'
import { C, FONT, S, short } from '../theme'
import { protectionCell } from './protectionCell'
import type { KeyRow } from './view'

export const LAST_KEY = 'This browser needs at least one key.'

/** The names of `chain`'s key groups listing `address`. */
export const groupNames = (groups: KeyGroupView[] | undefined, address: string) =>
  (groups ?? []).filter((g) => g.keys.some((k) => k.key.toLowerCase() === address.toLowerCase())).map((g) => g.name)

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

export function KeyDetail(p: { row: KeyRow; groups?: KeyGroupView[]; chain?: string; canDelete: boolean; onDelete(a: Address): Promise<void>; onClose(): void }) {
  const [asking, setAsking] = useState(false)
  const names = groupNames(p.groups, p.row.address)
  return (
    <Drawer title={short(p.row.address)} onClose={p.onClose}>
      <Field label="Address">
        <code style={{ fontFamily: FONT.mono, fontSize: 12, overflowWrap: 'anywhere', flex: 1 }}>{p.row.address}</code>
        <button type="button" aria-label="Copy address" onClick={() => void navigator.clipboard?.writeText(p.row.address).catch(() => {})} className="hov"
          style={{ ...S.secondary(true), minHeight: 32, padding: '0 10px', fontSize: 12, flex: 'none' }}>Copy</button>
      </Field>
      {p.row.label && <Field label="Protection">{protectionCell(p.row)}</Field>}
      {p.chain && <Field label={`In key groups (${p.chain})`}>{names.length ? names.join(', ') : '—'}</Field>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" disabled={!p.canDelete} title={p.canDelete ? undefined : LAST_KEY} onClick={() => setAsking(true)} className="hov"
          style={{ ...S.secondary(p.canDelete), color: p.canDelete ? C.error : C.muted, borderColor: p.canDelete ? C.errorBorder : undefined }}>Delete key</button>
        {!p.canDelete && <span style={{ fontSize: 13, color: C.muted }}>{LAST_KEY}</span>}
      </div>
      {asking && <DeleteKeyModal address={p.row.address} groups={p.groups} chain={p.chain} onDelete={p.onDelete} onDone={p.onClose} onClose={() => setAsking(false)} />}
    </Drawer>
  )
}
