import { C, FONT } from '../theme'
import { TYPES, permBadge, tile, type ContractCardView } from './view'

/** The prototype's "contracts: browse" card. */
export function ContractCard(p: { card: ContractCardView; onOpen(): void }) {
  const c = p.card
  return (
    <button type="button" onClick={p.onOpen} className="card"
      style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 20, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14, font: 'inherit', color: C.ink, textAlign: 'left', cursor: 'pointer' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span aria-hidden="true" style={tile(c.type, 44, 11)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[c.type].icon} /></svg>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>{c.name}</span>
          <span style={{ fontSize: 13, color: C.muted }}>{c.sub}</span>
        </span>
      </span>
      <span style={{ fontSize: 14, lineHeight: 1.45, color: C.muted }}>{c.desc}</span>
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 12, borderTop: `1px solid ${C.divider}` }}>
        <span style={permBadge(c.perm)}>{c.perm}</span>
        <span style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{c.short}</span>
      </span>
    </button>
  )
}
