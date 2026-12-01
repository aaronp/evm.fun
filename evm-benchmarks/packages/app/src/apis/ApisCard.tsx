import { useState } from 'react'
import { parseMapping, type ContractView } from '@evmb/workspace'
import { labelOf } from '../apps/group'
import { card } from '../contracts/view'
import { cancelled, text } from '../state'
import { C, FONT, S } from '../theme'
import { alert, h3 } from './ApiPage'

/**
 * A contract's APIs (those serving it), each opening its page; for the chain admin, Add API with a name (`name` by
 * default) and routes (`routes` by default; blank: the contract's default mapping), validated as typed. Not an admin
 * (`canAdd` false): Add API disabled with why (`denied`).
 */
export function ApisCard(p: {
  apis?: ContractView[]; canAdd?: boolean; denied?: string; name: string; routes: string
  onOpen(alias: string): void; onAdd(a: { name: string; routes: string }): Promise<void>
}) {
  const [form, setForm] = useState<{ name?: string; routes?: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = form?.name ?? p.name
  const routes = form?.routes ?? p.routes
  let bad = ''
  if (routes.trim()) try { parseMapping(routes) } catch (e) { bad = (e as Error).message }
  const ok = !busy && name.trim() !== '' && !bad
  const add = () => {
    setBusy(true)
    setError('')
    p.onAdd({ name: name.trim(), routes }).then(() => setForm(undefined), (e) => { if (!cancelled(e)) setError(text(e)) }).finally(() => setBusy(false))
  }
  return (
    <section aria-label="APIs" style={card}>
      {h3('APIs')}
      {p.apis && (p.apis.length
        ? <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {p.apis.map((a) => <li key={a.name}><button type="button" onClick={() => p.onOpen(a.name)} className="hov" style={{ ...S.secondary(true), minHeight: 36, padding: '0 12px', fontSize: 13, fontFamily: FONT.mono }}>{labelOf(p.apis!, a.name)}</button></li>)}
          </ul>
        : <p style={{ margin: 0, fontSize: 14, color: C.muted }}>No APIs yet</p>)}
      {p.canAdd === false && <div><button type="button" disabled title={p.denied ?? 'You don’t have Deploy permission.'} style={S.secondary(false)}>Add API</button></div>}
      {p.canAdd && (form
        ? <form onSubmit={(e) => { e.preventDefault(); if (ok) add() }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={S.label}>Name on this chain
              <input type="text" value={name} disabled={busy} spellCheck={false} onChange={(e) => setForm({ ...form, name: e.target.value })} style={S.input} />
            </label>
            <label style={S.label}>Routes
              <textarea value={routes} disabled={busy} spellCheck={false} rows={12} onChange={(e) => setForm({ ...form, routes: e.target.value })}
                style={{ ...S.input, padding: 12, fontFamily: FONT.mono, fontSize: 13, resize: 'vertical' }} />
            </label>
            {bad && alert(bad)}
            {error && alert(error)}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="submit" disabled={!ok} aria-busy={busy} style={S.primary(ok)}>Add API</button>
              <button type="button" onClick={() => setForm(undefined)} disabled={busy} style={S.secondary(!busy)}>Cancel</button>
            </div>
          </form>
        : <div><button type="button" onClick={() => setForm({})} style={S.secondary(true)}>Add API</button></div>)}
    </section>
  )
}
