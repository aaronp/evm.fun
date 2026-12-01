import type { Mechanism } from '@evmb/keys'
import { C } from '../theme'
import { PROTECTIONS } from './protection'
import { ProtectionIcon } from './ProtectionIcon'

/** "Protect with": Passkey · Passphrase · No protection (Passkey disabled where this browser has no WebAuthn). */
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
            <ProtectionIcon m={o.id} />{o.label}
          </label>
        )
      })}
    </fieldset>
  )
}
