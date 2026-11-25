import { useState } from 'react'
import type { AccessView, Workspace } from '@evmb/workspace'
import { cancelled, text } from '../state'
import { C, FONT, R, S } from '../theme'
import { accessErrorCopy, accessRows, chainLink } from './view'

/**
 * Add (with `role`) or Remove (without) `address` on chain `id`, then its fresh access.
 * Rejects with the message to show (`cancelled` as is).
 */
export async function changeAccess(ws: Pick<Workspace, 'grant' | 'revoke' | 'access'>, id: string, address: string, role?: 'read' | 'write'): Promise<AccessView> {
  try {
    await (role ? ws.grant(id, address.trim(), role) : ws.revoke(id, address))
  } catch (e) {
    throw new Error(accessErrorCopy(text(e)))
  }
  return ws.access(id)
}

// the prototype's member-kind chip
const chip = { padding: '2px 7px', borderRadius: 6, background: '#F2F4F7', color: '#344054', fontSize: 11, fontWeight: 600 } as const
const row = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderTop: '1px solid #EAECF0' } as const

/** Who has access to chain `id` (for its admin): rows with Remove, an Add row, and Copy link. `onChange` rejects with the message to show. */
export function AccessSection(p: { id: string; access: AccessView; me?: string; onChange(address: string, role?: 'read' | 'write'): Promise<void> }) {
  const [address, setAddress] = useState('')
  const [role, setRole] = useState<'read' | 'write'>('read')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const link = chainLink(p.id)
  const run = (a: string, r?: 'read' | 'write') => {
    setBusy(true)
    setError('')
    p.onChange(a, r).then(() => { if (r) setAddress('') }, (e) => { if (!cancelled(e)) setError(text(e)) }).finally(() => setBusy(false))
  }
  const canAdd = !busy && address.trim() !== ''
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 24, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Who has access</h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: C.muted }}>Read means they can see everything on this chain.</p>
      </div>
      <div style={{ border: '1px solid #EAECF0', borderRadius: 12, overflow: 'hidden' }}>
        {accessRows(p.access, p.me).map((m, i) => (
          <div key={m.address} style={i === 0 ? { ...row, borderTop: 0 } : row}>
            <span title={m.address} style={{ fontFamily: FONT.mono, fontSize: 14, fontWeight: 600 }}>{m.short}</span>
            <span style={chip}>{m.badge}</span>
            <span style={{ flex: 1 }} />
            {m.canRemove && <button type="button" onClick={() => run(m.address)} disabled={busy} aria-label={`Remove ${m.short}`} className="hov" style={{ ...S.secondary(!busy), minHeight: 36, padding: '0 12px', fontSize: 13 }}>Remove</button>}
          </div>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (canAdd) run(address, role) }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ ...S.label, flex: '1 1 320px' }}>Address
          <input type="text" value={address} onChange={(e) => { setAddress(e.target.value); setError('') }} placeholder="0x…" spellCheck={false} style={{ ...S.input, fontFamily: FONT.mono }} />
        </label>
        <label style={S.label}>Access
          <select value={role} onChange={(e) => setRole(e.target.value as 'read' | 'write')} style={S.input}>
            <option value="read">Read</option>
            <option value="write">Write</option>
          </select>
        </label>
        <button type="submit" disabled={!canAdd} style={S.primary(canAdd)}>Add</button>
      </form>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}>{error}</p>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px', borderRadius: R.md, background: '#F9FAFB', border: '1px solid #EAECF0' }}>
        <span style={{ flex: '1 1 260px', minWidth: 0, fontFamily: FONT.mono, fontSize: 13, color: C.text, userSelect: 'all', overflowWrap: 'anywhere' }}>{link}</span>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(link).catch(() => {})} className="hov" style={{ ...S.secondary(true), minHeight: 36, padding: '0 12px', fontSize: 13 }}>Copy link</button>
      </div>
    </section>
  )
}
