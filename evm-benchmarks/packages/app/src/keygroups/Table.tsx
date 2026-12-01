import type { ReactNode } from 'react'
import { C, S } from '../theme'

const plus = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>

const cell = { padding: '12px 16px', textAlign: 'left', verticalAlign: 'middle' } as const

/** The tables' one style (the cards' bordered rows): a header of `columns`' titles, a row per item, `empty` when none; `action` sits under it. */
export function Table<T>(p: { columns: { title: ReactNode; key?: string; cell(r: T): ReactNode }[]; rows: T[]; empty: string; action?: { label: string; onClick(): void; disabled?: string }
  /** a round ＋ above the table; `disabled` is the tooltip reason it can't be used */
  add?: { label: string; onClick(): void; disabled?: string }
  /** rows open a detail (a click, Enter or Space); `selected` marks the open one */
  onSelect?(r: T): void; selected?(r: T): boolean
  /** a last, untitled cell at each row's right end, shown on hover or focus (`.row-action`) */
  rowAction?(r: T): ReactNode }) {
  return (
    <>
      {p.add && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" aria-label={p.add.label} title={p.add.disabled ?? p.add.label} disabled={!!p.add.disabled} onClick={p.add.onClick} className="hov"
            style={{ width: 44, height: 44, borderRadius: 22, border: 0, display: 'grid', placeItems: 'center', ...(p.add.disabled ? { background: C.disabledBg, color: C.muted, cursor: 'not-allowed' } : { background: C.accent, color: '#FFFFFF', cursor: 'pointer' }) }}>{plus}</button>
        </div>
      )}
      <div style={{ border: '1px solid #EAECF0', borderRadius: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, color: C.text }}>
          <thead>
            <tr style={{ background: '#F9FAFB' }}>
              {p.columns.map((c) => <th key={c.key ?? String(c.title)} scope="col" style={{ ...cell, fontSize: 12, fontWeight: 600, color: C.muted }}>{c.title}</th>)}
              {p.rowAction && <th aria-hidden="true" style={cell} />}
            </tr>
          </thead>
          <tbody>
            {p.rows.length === 0
              ? <tr><td colSpan={p.columns.length + (p.rowAction ? 1 : 0)} style={{ ...cell, borderTop: '1px solid #EAECF0', color: C.muted }}>{p.empty}</td></tr>
              : p.rows.map((r, i) => (
                  <tr key={i} style={{ borderTop: '1px solid #EAECF0', ...(p.onSelect ? { cursor: 'pointer' } : {}), ...(p.selected?.(r) ? { background: C.accentSoft } : {}) }}
                    {...(p.onSelect ? {
                      className: 'row-select', tabIndex: 0, 'aria-selected': !!p.selected?.(r),
                      // a link or button in a cell does its own thing
                      onClick: (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('button,a')) p.onSelect!(r) },
                      onKeyDown: (e: React.KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); p.onSelect!(r) } },
                    } : {})}>
                    {p.columns.map((c) => <td key={c.title} style={cell}>{c.cell(r)}</td>)}
                    {p.rowAction && <td style={{ ...cell, textAlign: 'right', padding: '4px 12px' }}><span className="row-action">{p.rowAction(r)}</span></td>}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {p.action && <div><button type="button" onClick={p.action.onClick} title={p.action.disabled} disabled={!!p.action.disabled} className="hov" style={S.secondary(!p.action.disabled)}>{p.action.label}</button></div>}
    </>
  )
}
