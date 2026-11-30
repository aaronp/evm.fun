import type { ReactNode } from 'react'
import type { ChainRecord, ContractView } from '@evmb/workspace'
import { Empty } from '../shell/Empty'
import { Stopped } from '../identity/IdentityCard'
import { C, R } from '../theme'
import { ContractCard } from './ContractCard'
import type { MarketEntry } from '../studio/market'
import { TYPES, contractCard, tile, type ContractType } from './view'

const ALL = 'M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8z'
type Market = { url: string; entries: MarketEntry[] }
const cards = (chain: ChainRecord, list: ContractView[], market?: Market) => list.map((c) => ({ alias: c.name, ...contractCard(c, chain.name, market) }))

/** The prototype's "contracts: browse" pane for the selected chain (`list` once read, or `error`); `market` (the current index) types its entries; `keyEntries` (its card) above the list. */
export function ContractsPage(p: { chain?: ChainRecord; list?: ContractView[]; error?: string; market?: Market; keyEntries?: ReactNode; onOpen(alias: string): void }) {
  if (!p.chain) return <Empty title="No chain selected" text="Choose a chain to see its contracts." />
  const shown = p.list && cards(p.chain, p.list, p.market)
  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
      {p.keyEntries}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>All contracts</h2>
        {shown && <span style={{ fontSize: 14, color: C.muted }}>{shown.length}</span>}
      </div>
      {p.error && <p role="alert" style={{ margin: 0, padding: 14, borderRadius: R.md, background: C.errorBg, border: `1px solid ${C.errorBorder}`, fontSize: 14, color: C.error }}><Stopped t={p.error} /></p>}
      {shown && (shown.length
        ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
            {shown.map((c) => <ContractCard key={c.alias} card={c} onOpen={() => p.onOpen(c.alias)} />)}
          </div>
        : <p style={{ margin: 0, padding: 32, textAlign: 'center', fontSize: 14, color: C.muted, background: '#FFFFFF', border: `1px dashed ${C.field}`, borderRadius: 14 }}>No contracts yet</p>)}
    </div>
  )
}

const rowStyle = (on: boolean) => ({
  display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 48, padding: '7px 10px', borderRadius: R.md, font: 'inherit', color: C.ink, cursor: 'pointer',
  ...(on ? { background: '#FFFFFF', border: '1px solid #C7D7FE', boxShadow: '0 1px 2px rgba(16,24,40,.06)' } : { background: 'transparent', border: '1px solid transparent' }),
}) as const
const mark = (d: string) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>

const PLUS = 'M12 5v14M5 12h14'

/**
 * The prototype's SECOND TIER for Contracts: `Deploy to <chain>` (disabled, with the reason, unless `canDeploy`), then
 * All contracts N (browse; current when `open` and `deploying` aren't set), then the contracts grouped by type.
 */
export function ContractList(p: {
  chain?: ChainRecord; list?: ContractView[]; open?: string; deploying?: boolean; canDeploy?: boolean; market?: Market
  onDeploy(): void; onBrowse(): void; onOpen(alias: string): void
}) {
  const can = !!p.chain && !!p.canDeploy
  // undefined canDeploy: still checking, no note yet
  const note = !p.chain ? 'Select a chain to deploy contracts to it.' : p.canDeploy === false ? `You don’t have Deploy permission on ${p.chain.name}.` : ''
  const shown = p.chain && p.list ? cards(p.chain, p.list, p.market) : []
  const row = (key: string, on: boolean, onClick: () => void, icon: React.ReactNode, name: string, sub?: string, count?: number) => (
    <li key={key}>
      <button type="button" onClick={onClick} aria-current={on ? 'true' : 'false'} style={rowStyle(on)}>
        {icon}
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1, textAlign: 'left' }}>
          <span style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          {sub && <span style={{ fontSize: 12, color: C.muted }}>{sub}</span>}
        </span>
        {count !== undefined && <span style={{ fontSize: 12, color: C.muted }}>{count}</span>}
      </button>
    </li>
  )
  const list = { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 } as const
  return (
    <aside aria-label="Contracts list" style={{ flex: '0 0 300px', display: 'flex', flexDirection: 'column', gap: 2, padding: 12, background: '#F5F8FF', borderRight: `1px solid ${C.border}`, overflowY: 'auto' }}>
      <button type="button" onClick={p.onDeploy} disabled={!can} className="hov"
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, padding: '0 12px', border: 0, borderRadius: R.md, background: 'transparent', font: 'inherit', fontSize: 15, ...(can ? { color: C.text, cursor: 'pointer' } : { color: C.faint }) }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={PLUS} /></svg>
        {p.chain ? `Deploy to ${p.chain.name}` : 'Deploy contract'}
      </button>
      {note && <p style={{ margin: '4px 12px', fontSize: 12, lineHeight: 1.45, color: C.warn }}>{note}</p>}
      <div style={{ height: 1, background: C.border, margin: '8px 4px' }} />
      <ul style={list}>
        {row('all', p.open === undefined && !p.deploying, p.onBrowse,
          <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: 8, display: 'grid', placeItems: 'center', background: '#EAECF0', color: '#344054' }}>{mark(ALL)}</span>,
          'All contracts', undefined, p.list?.length)}
      </ul>
      {(Object.keys(TYPES) as ContractType[]).map((t) => {
        const of = shown.filter((c) => c.type === t)
        return of.length > 0 && (
          <div key={t} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <h2 style={{ margin: '12px 12px 4px', fontSize: 12, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: C.muted }}>{t}</h2>
            <ul style={list}>
              {of.map((c) => row(c.alias, p.open === c.alias, () => p.onOpen(c.alias), <span aria-hidden="true" style={tile(t, 30, 8)}>{mark(TYPES[t].icon)}</span>, c.name, c.perm))}
            </ul>
          </div>
        )
      })}
      {p.list?.length === 0 && <p style={{ margin: '0 12px', fontSize: 13, color: C.muted }}>No contracts yet</p>}
    </aside>
  )
}
