import type { ReactNode } from 'react'
import { C, ICONS, R, S } from '../theme'
import type { Section } from './Nav'
import { ProfileMenu, type ProfileProps } from './ProfileMenu'

const HEADINGS: Record<Section, { title: string; icon: string }> = {
  contacts: { title: 'Contacts', icon: ICONS.contacts },
  chains: { title: 'Chains', icon: ICONS.chains },
  contracts: { title: 'Contracts', icon: ICONS.contracts },
  wallets: { title: 'Wallets', icon: ICONS.wallets },
}

/** The prototype's APP BAR: nav toggle + brand, the section heading (or `heading`, e.g. the chain picker), Search contacts (in Contacts), Sign in (while `signedIn` is false), the profile menu. */
export function AppBar(p: { navOpen: boolean; onToggleNav(): void; section: Section; profile: ProfileProps; heading?: ReactNode; query?: string; onQuery?(q: string): void; signedIn?: boolean; onSignIn?(): void }) {
  const h = HEADINGS[p.section]
  return (
    <header style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', minHeight: 64, padding: '8px 16px 8px 8px', background: '#FFFFFF', borderBottom: `1px solid ${C.border}`, position: 'relative', zIndex: 20 }}>
      <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 8, width: p.navOpen ? 232 : 64 }}>
        <button type="button" onClick={p.onToggleNav} aria-label={p.navOpen ? 'Collapse navigation' : 'Expand navigation'} aria-expanded={p.navOpen} className="hov"
          style={{ flex: 'none', width: 44, height: 44, border: 0, borderRadius: R.md, background: 'transparent', display: 'grid', placeItems: 'center', cursor: 'pointer' }}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.text} strokeWidth="2" strokeLinecap="round"><path d={ICONS.menu} /></svg>
        </button>
        {p.navOpen && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: R.sm, background: C.ink, display: 'grid', placeItems: 'center' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /><path d="M10 6.5h4a3 3 0 0 1 3 3V14" /></svg>
            </span>
            <span style={{ fontWeight: 600, fontSize: 15, whiteSpace: 'nowrap' }}>Chain workspace</span>
          </span>
        )}
      </div>
      {p.heading ?? <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, padding: 4 }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 40, height: 40, borderRadius: R.md, background: C.accent, color: '#FFFFFF', display: 'grid', placeItems: 'center' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={h.icon} /></svg>
        </span>
        <span style={{ fontSize: 17, fontWeight: 600 }}>{h.title}</span>
      </div>}
      <div style={{ flex: '1 1 8px' }} />
      {p.section === 'contacts' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 40, padding: '0 14px', border: `1px solid ${C.field}`, borderRadius: R.pill, background: '#FFFFFF', flex: '0 1 280px', minWidth: 180 }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={C.placeholder} strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Search contacts</span>
          <input type="search" value={p.query ?? ''} onChange={(e) => p.onQuery?.(e.target.value)} placeholder="Search contacts" style={{ border: 0, outline: 0, font: 'inherit', fontSize: 14, flex: 1, minWidth: 0, background: 'transparent', color: C.ink }} />
        </label>
      )}
      {p.signedIn === false && <button type="button" onClick={p.onSignIn} style={{ ...S.primary(true), flex: 'none', minHeight: 40 }}>Sign in</button>}
      <ProfileMenu {...p.profile} />
    </header>
  )
}
