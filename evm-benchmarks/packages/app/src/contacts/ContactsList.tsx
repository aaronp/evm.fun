import type { Ref } from '@evmb/workspace'
import { C, ICONS, R } from '../theme'
import type { ContactSection } from './view'

const PLUS = 'M12 5v14M5 12h14'
const icon = (d: string) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={d} /></svg>
)
const action = { display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, padding: '0 12px', border: 0, borderRadius: R.md, background: 'transparent', font: 'inherit', fontSize: 15, color: C.text, cursor: 'pointer' } as const
/** The prototype's S.avatar: round for people, rounded square for devices and groups. */
export const avatar = (color: string, round: boolean, size: number) => ({
  flex: 'none', width: size, height: size, display: 'grid', placeItems: 'center', color: '#FFFFFF', fontWeight: 700,
  fontSize: Math.round(size / 3), background: color, borderRadius: round ? R.pill : Math.round(size / 4),
}) as const

/** The prototype's SECOND TIER for Contacts: Add contact and New group, then You, People, Devices, Groups. */
export function ContactsList(p: { sections: ContactSection[]; selected?: Ref; onPick(ref: Ref): void; onNewContact(): void; onNewGroup(): void }) {
  return (
    <aside aria-label="Contacts list" style={{ flex: '0 0 300px', display: 'flex', flexDirection: 'column', gap: 2, padding: 12, background: '#F5F8FF', borderRight: `1px solid ${C.border}`, overflowY: 'auto' }}>
      <button type="button" onClick={p.onNewContact} className="hov" style={action}>{icon(PLUS)}Add contact</button>
      <button type="button" onClick={p.onNewGroup} className="hov" style={action}>{icon(ICONS.group)}New group</button>
      <div style={{ height: 1, background: C.border, margin: '8px 4px' }} />
      {p.sections.map((s) => (
        <div key={s.title} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <h2 style={{ margin: '12px 12px 4px', fontSize: 12, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: C.muted }}>{s.title}</h2>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {s.rows.map((r) => {
              const on = p.selected?.kind === r.ref.kind && p.selected.id === r.ref.id
              return (
                <li key={r.ref.id}>
                  <button type="button" onClick={() => p.onPick(r.ref)} aria-current={on ? 'true' : 'false'}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 48, padding: '7px 10px', borderRadius: R.md, font: 'inherit', color: C.ink, cursor: 'pointer', ...(on ? { background: '#FFFFFF', border: '1px solid #C7D7FE', boxShadow: '0 1px 2px rgba(16,24,40,.06)' } : { background: 'transparent', border: '1px solid transparent' }) }}>
                    <span aria-hidden="true" style={avatar(r.color, r.round, 30)}>{r.initials}</span>
                    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1, textAlign: 'left' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 500 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                        {r.tag && <span style={{ padding: '1px 6px', borderRadius: 6, background: C.disabledBg, color: C.text, fontSize: 11, fontWeight: 600, letterSpacing: '.04em' }}>{r.tag}</span>}
                      </span>
                      {r.problem && <span style={{ fontSize: 12, color: C.warn }}>{r.problem}</span>}
                    </span>
                    <span style={{ fontSize: 12, color: C.muted }}>{r.count}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {s.rows.length === 0 && <p style={{ margin: '0 12px', fontSize: 13, color: C.muted }}>{s.empty}</p>}
        </div>
      ))}
    </aside>
  )
}
