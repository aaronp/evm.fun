// The gear's Rename, icon & position: an installed contract's label and icon (moving is the arrows beside its title).
import { useState } from 'react'
import type { ContractView, Meta } from '@evmb/workspace'
import { TYPES, tile, type ContractType } from '../contracts/view'
import { useRun } from '../identity/IdentityCard'
import { Modal } from '../shell/Modal'
import { C, S } from '../theme'
import { iconOf } from './group'
import type { Kind } from './kinds'

/**
 * `c`'s Label (blank: its alias) and Icon (one of TYPES; its kind's type, `kind`, stores none). `onSave` gets the new
 * label and icon, undefined to clear; it rejects with the error to show.
 */
export function MetaDialog(p: { c: ContractView; kind?: Kind; onSave(m: Pick<Meta, 'label' | 'icon'>): Promise<void>; onClose(): void }) {
  const [label, setLabel] = useState(p.c.meta.label ?? '')
  const [icon, setIcon] = useState(iconOf(p.c, p.kind))
  const { busy, error, run } = useRun()
  const save = () => run(() => p.onSave({ label: label.trim() || undefined, icon: icon === (p.kind?.type ?? 'Custom') ? undefined : icon }), p.onClose)
  return (
    <Modal title="Rename, icon & position" intro={`How ${p.c.name} shows on this chain. To move it, use the arrows beside its name.`} error={error}
      confirmLabel="Save" canConfirm={!busy} canClose={!busy} onConfirm={save} onClose={p.onClose}>
      <label style={S.label}>Label<input type="text" value={label} maxLength={40} placeholder={p.c.name} onChange={(e) => setLabel(e.target.value)} style={S.input} /></label>
      <div style={S.label}>Icon
        <div role="radiogroup" aria-label="Icon" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {(Object.keys(TYPES) as ContractType[]).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={t === icon} aria-label={t} title={t} onClick={() => setIcon(t)}
              style={{ ...tile(t, 40, 10), cursor: 'pointer', border: `2px solid ${t === icon ? C.accent : 'transparent'}` }}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[t].icon} /></svg>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}
