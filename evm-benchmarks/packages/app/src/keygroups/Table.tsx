import type { ReactNode } from 'react'
import { C, S } from '../theme'

const cell = { padding: '12px 16px', textAlign: 'left', verticalAlign: 'middle' } as const

/** The tables' one style (the cards' bordered rows): a header of `columns`' titles, a row per item, `empty` when none; `action` sits under it. */
export function Table<T>(p: { columns: { title: string; cell(r: T): ReactNode }[]; rows: T[]; empty: string; action?: { label: string; onClick(): void } }) {
  return (
    <>
      <div style={{ border: '1px solid #EAECF0', borderRadius: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, color: C.text }}>
          <thead>
            <tr style={{ background: '#F9FAFB' }}>
              {p.columns.map((c) => <th key={c.title} scope="col" style={{ ...cell, fontSize: 12, fontWeight: 600, color: C.muted }}>{c.title}</th>)}
            </tr>
          </thead>
          <tbody>
            {p.rows.length === 0
              ? <tr><td colSpan={p.columns.length} style={{ ...cell, borderTop: '1px solid #EAECF0', color: C.muted }}>{p.empty}</td></tr>
              : p.rows.map((r, i) => (
                  <tr key={i} style={{ borderTop: '1px solid #EAECF0' }}>
                    {p.columns.map((c) => <td key={c.title} style={cell}>{c.cell(r)}</td>)}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {p.action && <div><button type="button" onClick={p.action.onClick} className="hov" style={S.secondary()}>{p.action.label}</button></div>}
    </>
  )
}
