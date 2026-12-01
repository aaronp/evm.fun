// The app view's gear (⚙): the rest of an app, in ProfileMenu's style.
import { useEffect, useRef } from 'react'
import { KEPT } from '@evmb/workspace'
import { C, S } from '../theme'

export const PANELS = ['Permissions', 'Read & write', 'Events', 'ABI', 'Block explorer', 'APIs'] as const
export type Panel = (typeof PANELS)[number]
export type GearItem = Panel | 'Rename, icon & position' | 'Open in Studio' | 'Uninstall'

/**
 * Rename, icon & position when the chain's Aliases keeps metadata (`meta`; disabled with why unless `admin`), the panels, Open in Studio (disabled unless `studio`), then Uninstall (not for kept names; once `admin` is read, disabled
 * with why, `denied`, when false); closes on choose, Escape or a click outside.
 */
export function GearMenu(p: { open: boolean; name: string; studio: boolean; admin?: boolean; meta?: boolean; denied?: string; onToggle(): void; onChoose(i: GearItem): void }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!p.open) return
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) p.onToggle() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); p.onToggle() } }
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc, true) // capture: before the Drawer's, whose bubble listener skips a defaultPrevented Escape
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc, true) }
  }, [p.open])
  const item = (i: GearItem, enabled = true, color?: string, why?: string) => (
    <button key={i} type="button" role="menuitem" className="hov" disabled={!enabled} title={enabled ? undefined : why} onClick={() => { p.onToggle(); p.onChoose(i) }}
      style={{ ...S.menuItem, minHeight: 36, fontSize: 13, ...(color && { color }), ...(!enabled && { color: C.faint, cursor: 'default' }) }}>{i}</button>
  )
  return (
    <div ref={root} style={{ position: 'relative' }}>
      <button type="button" onClick={p.onToggle} aria-haspopup="menu" aria-expanded={p.open} aria-label="App menu" className="hov"
        style={{ width: 34, height: 34, border: `1px solid ${C.field}`, borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: 16, background: '#FFFFFF', cursor: 'pointer' }}>⚙</button>
      {p.open && (
        <div role="menu" aria-label="App" style={{ ...S.menu, top: 40, width: 210, zIndex: 2 }}>
          {p.meta && <>
            {item('Rename, icon & position', p.admin === true, undefined, p.denied ?? 'You don’t have Deploy permission.')}
            <div role="separator" style={{ height: 1, background: C.divider, margin: '4px 0' }} />
          </>}
          {PANELS.map((x) => item(x))}
          {item('Open in Studio', p.studio)}
          {p.admin !== undefined && !KEPT.includes(p.name) && <>
            <div role="separator" style={{ height: 1, background: C.divider, margin: '4px 0' }} />
            {item('Uninstall', p.admin, C.error, p.denied ?? 'You don’t have Deploy permission.')}
          </>}
        </div>
      )}
    </div>
  )
}
