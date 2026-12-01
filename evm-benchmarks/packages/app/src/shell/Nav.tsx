import type { ReactNode } from 'react'
import { byPosition, type ContractView } from '@evmb/workspace'
import { labelOf, place } from '../apps/group'
import { kindOf, type Market } from '../apps/kinds'
import { ContractIcon } from '../contracts/ContractIcon'
import type { Nav as NavTo } from '../nav'
import { C, ICONS, R } from '../theme'
import { NavLink } from './NavLink'

export type Section = 'contacts' | 'chains' | 'contracts' | 'wallets'

/** A contract pinned to the nav: its icon and label, linking to its app. */
export type Pin = { key: string; label: string; icon: ReactNode; to: NavTo }

/** Chain `on`'s contracts with Show in nav bar (`meta.nav`), in display order; none without a chain. */
export const navPins = (on: string | undefined, installed: ContractView[], market?: Market): Pin[] => !on ? [] : byPosition(installed).filter((c) => c.meta.nav).map((c) => ({
  key: c.name, label: labelOf([c], c.name), icon: <ContractIcon meta={c.meta} kind={kindOf(c, market)} size={24} />, to: { s: 'contracts', on, ...place(installed, c.name, market) },
}))

/** The NAV: Wallets (the registered wallets) first, then Contacts (contacts + groups), Chains › Contracts (the selected chain's count, once read), then its `pins`. */
export function Nav(p: { open: boolean; section: Section; contactCount?: number; chainCount: number; contractCount?: number; walletCount?: number; pins?: Pin[]; onPick(s: Section): void }) {
  const items: { key: Section; label: string; icon: string; count?: number }[] = [
    { key: 'wallets', label: 'Wallets', icon: ICONS.wallets, count: p.walletCount },
    { key: 'contacts', label: 'Contacts', icon: ICONS.contacts, count: p.contactCount },
    { key: 'chains', label: 'Chains', icon: ICONS.chains, count: p.chainCount },
    { key: 'contracts', label: 'Contracts', icon: ICONS.contracts, count: p.contractCount },
  ]
  return (
    <nav aria-label="Primary" style={{ flex: 'none', width: p.open ? 240 : 72, display: 'flex', flexDirection: 'column', gap: 4, padding: 12, background: '#FFFFFF', borderRight: `1px solid ${C.border}`, overflowY: 'auto' }}>
      {items.map((n) => {
        const on = n.key === p.section
        return (
          <button key={n.key} type="button" onClick={() => p.onPick(n.key)} aria-current={on ? 'page' : undefined} aria-label={n.label} title={n.label}
            style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 48, padding: '8px 12px', border: 0, borderRadius: R.md, font: 'inherit', fontWeight: 600, textAlign: 'left', cursor: 'pointer', background: on ? C.accent : 'transparent', color: on ? '#FFFFFF' : C.text }}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={n.icon} /></svg>
            {p.open && (
              <>
                <span style={{ flex: 1, minWidth: 0, fontSize: 15 }}>{n.label}</span>
                {n.count !== undefined && <span style={{ fontSize: 13, fontWeight: 500, color: on ? '#FFFFFF' : C.muted }}>{n.count}</span>}
              </>
            )}
          </button>
        )
      })}
      {p.pins?.map((n) => (
        <NavLink key={n.key} to={n.to} aria-label={p.open ? undefined : n.label} title={n.label}
          style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 40, padding: p.open ? '4px 12px 4px 24px' : '4px 10px', borderRadius: R.md, color: C.text, fontSize: 14, fontWeight: 500 }}>
          {n.icon}
          {p.open && <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.label}</span>}
        </NavLink>
      ))}
    </nav>
  )
}
