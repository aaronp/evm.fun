import { useEffect, useRef, type ReactNode } from 'react'
import { C, R, SHADOW } from '../theme'

/** A right-side detail panel: title, ✕, Escape closes (unless something inside already handled it), focus moves in on open and back where it was on close. */
export function Drawer(p: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(p.onClose)
  close.current = p.onClose
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) close.current() }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      // the row that opened it, unless focus already went somewhere better (a newly clicked row)
      if (from?.isConnected && (!document.activeElement || document.activeElement === document.body)) from.focus()
    }
  }, [])
  return (
    <div ref={ref} role="dialog" aria-label={p.title} tabIndex={-1}
      style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(420px, 100vw)', zIndex: 40, background: '#FFFFFF', borderLeft: `1px solid ${C.border}`, boxShadow: SHADOW.menu, display: 'flex', flexDirection: 'column', outline: 'none', borderRadius: `${R.lg}px 0 0 ${R.lg}px` }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '16px 20px', borderBottom: `1px solid ${C.divider}` }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, overflowWrap: 'anywhere' }}>{p.title}</h2>
        <button type="button" aria-label="Close" onClick={p.onClose} className="hov"
          style={{ flex: 'none', width: 44, height: 44, border: 0, borderRadius: R.md, background: 'transparent', color: C.text, cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>{p.children}</div>
    </div>
  )
}
