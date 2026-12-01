import { useEffect, useRef, useState } from 'react'
import type { Mechanism } from '@evmb/keys'
import { C, S } from '../theme'
import { PROTECTIONS } from './protection'
import { ProtectionIcon } from './ProtectionIcon'

/** A menu's root ref: an open menu closes on a click outside it or Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) close() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  return root
}

/** The protections as a menu (below its root, right-aligned), `value` ticked; passkey disabled where the browser has none. */
export function ProtectionMenu(p: { value?: Mechanism; onPick(m: Mechanism): void; labelOf?(m: Mechanism): string }) {
  const noPasskey = typeof PublicKeyCredential === 'undefined'
  return (
    <div role="menu" aria-label="Protect with" style={{ ...S.menu, top: '100%', right: 0 }}>
      {PROTECTIONS.map((o) => (
        <button key={o.id} type="button" role="menuitem" className="hov" disabled={o.id === 'passkey-prf' && noPasskey} onClick={() => p.onPick(o.id)}
          style={{ ...S.menuItem, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ProtectionIcon m={o.id} />
          <span style={{ flex: 1 }}>{p.labelOf ? p.labelOf(o.id) : o.label}</span>
          <span aria-hidden="true" style={{ color: C.muted, visibility: o.id === p.value ? 'visible' : 'hidden' }}>✓</span>
        </button>
      ))}
    </div>
  )
}

/** `[icon Generate | ▾]`: the main part generates with `value`; the menu picks a protection, then generates with it. */
export function GenerateButton(p: { value: Mechanism; onChange(m: Mechanism): void; onGenerate(m: Mechanism): void; busy: boolean; label?: string }) {
  const [open, setOpen] = useState(false)
  const root = useDismiss(open, () => setOpen(false))
  const pick = (m: Mechanism) => { setOpen(false); p.onChange(m); p.onGenerate(m) }
  const half = { ...S.secondary(!p.busy), display: 'inline-flex', alignItems: 'center', gap: 8 }
  return (
    <div ref={root} style={{ position: 'relative', display: 'inline-flex' }}>
      <button type="button" disabled={p.busy} onClick={() => p.onGenerate(p.value)} className="hov"
        style={{ ...half, borderTopRightRadius: 0, borderBottomRightRadius: 0 }}><ProtectionIcon m={p.value} />{p.label ?? 'Generate'}</button>
      <button type="button" disabled={p.busy} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label="Choose protection" className="hov"
        style={{ ...half, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: 0, padding: '0 10px' }}>▾</button>
      {open && <ProtectionMenu value={p.value} onPick={pick} />}
    </div>
  )
}
