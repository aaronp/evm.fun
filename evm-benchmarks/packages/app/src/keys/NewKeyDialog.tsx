import { useState } from 'react'
import type { Mechanism } from '@evmb/keys'
import { Modal } from '../shell/Modal'
import { C } from '../theme'
import { PROTECTIONS } from './protection'

/** "Protect with": Passkey · Passphrase · Nothing (Passkey disabled where this browser has no WebAuthn). */
export function ProtectionPicker(p: { value: Mechanism; onChange(m: Mechanism): void; disabled?: boolean }) {
  const noPasskey = typeof PublicKeyCredential === 'undefined'
  return (
    <fieldset style={{ margin: 0, padding: 0, border: 0, display: 'flex', gap: 18, flexWrap: 'wrap' }}>
      <legend style={{ padding: 0, marginBottom: 8, fontSize: 13, fontWeight: 500, color: C.text }}>Protect with</legend>
      {PROTECTIONS.map((o) => {
        const off = p.disabled || (o.id === 'passkey-prf' && noPasskey)
        return (
          <label key={o.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 40, fontSize: 14, cursor: off ? 'default' : 'pointer', color: off ? C.muted : undefined }}>
            <input type="radio" name="protect-with" checked={p.value === o.id} disabled={off} onChange={() => p.onChange(o.id)} style={{ width: 18, height: 18 }} />
            {o.label}
          </label>
        )
      })}
    </fieldset>
  )
}

/** This browser's Generate: how to protect the new key; a cancelled passphrase or passkey sheet keeps it open. */
export function NewKeyDialog(p: { onCreate(m: Mechanism): Promise<void>; onClose(): void }) {
  const [m, setM] = useState<Mechanism>('passphrase')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = () => {
    setBusy(true); setError('')
    p.onCreate(m).catch((e) => {
      const t = e instanceof Error ? e.message : String(e)
      setError(t === 'cancelled' ? '' : t)
      setBusy(false)
    })
  }
  return (
    <Modal title="New key" intro="A new private key that stays in this browser." error={error}
      confirmLabel="Create key" canConfirm={!busy} canClose={!busy} onConfirm={submit} onClose={p.onClose}>
      <ProtectionPicker value={m} onChange={(x) => { setM(x); setError('') }} disabled={busy} />
    </Modal>
  )
}
