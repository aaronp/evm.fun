import { useState } from 'react'
import { checkContactName, type Contact } from '@evmb/workspace'
import { Modal } from '../shell/Modal'
import { C, S } from '../theme'

type Kind = 'person' | 'device'
const KINDS: { key: Kind; label: string }[] = [{ key: 'person', label: 'Person' }, { key: 'device', label: 'Device' }]

/** The prototype's "New contact" modal. `onCreate` undefined: the workspace isn't open yet. */
export function NewContactModal(p: { contacts: Contact[]; onCreate?(name: string, kind: Kind): Promise<void>; onClose(): void }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Kind>('person')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = () => {
    const bad = checkContactName(p.contacts, name)
    if (bad) return setError(bad)
    setBusy(true)
    p.onCreate!(name.trim(), kind).catch((e) => { setError(e instanceof Error ? e.message : String(e)); setBusy(false) })
  }
  return (
    <Modal title="New contact" intro="A person or a device you might give access to." error={error}
      confirmLabel="Create contact" canConfirm={!!p.onCreate && !busy} onConfirm={submit} onClose={p.onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <label style={S.label}>Name
          <input type="text" autoFocus value={name} onChange={(e) => { setName(e.target.value); setError('') }} placeholder="e.g. Jordan Lee" style={S.input} />
        </label>
        <fieldset style={{ margin: 0, padding: 0, border: 0, display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <legend style={{ padding: 0, marginBottom: 8, fontSize: 13, fontWeight: 500, color: C.text }}>This is a</legend>
          {KINDS.map((k) => (
            <label key={k.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 40, fontSize: 14, cursor: 'pointer' }}>
              <input type="radio" name="contact-kind" checked={kind === k.key} onChange={() => setKind(k.key)} style={{ width: 18, height: 18 }} />
              {k.label}
            </label>
          ))}
        </fieldset>
        <p style={{ margin: 0, fontSize: 13, color: C.muted }}>You'll add public keys, or a URL to read them from, next.</p>
      </div>
    </Modal>
  )
}
