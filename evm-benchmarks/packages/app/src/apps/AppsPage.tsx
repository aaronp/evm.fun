// The Contracts screen: the chain's installed apps, then (below an Available divider) the kinds it can install.
import { useEffect, useState, type CSSProperties } from 'react'
import type { ChainRecord, ContractView, Workspace } from '@evmb/workspace'
import { Empty } from '../shell/Empty'
import { Stopped } from '../identity/IdentityCard'
import { TYPES, tile, type ContractType } from '../contracts/view'
import { ContractIcon } from '../contracts/ContractIcon'
import { C, R } from '../theme'
import { groupApps, labelOf } from './group'
import { available, kindOf, type Kind, type Market } from './kinds'

const VIEWS = ['All', 'Installed', 'Available'] as const
type Shown = (typeof VIEWS)[number]
const KEY = 'contracts-view'

/** The toggle as remembered in this browser; All when unset, unknown or unreadable. */
export function savedView(): Shown {
  try { const v = localStorage.getItem(KEY); return VIEWS.find((x) => x === v) ?? 'All' } catch { return 'All' }
}
const saveView = (v: Shown) => { try { localStorage.setItem(KEY, v) } catch {} }

/** Each installed app's summary line (its kind's `summary`), by alias; read once per list, failures left blank. */
export function useSummaries(ws?: Workspace, chain?: ChainRecord, installed?: ContractView[]): Record<string, string> {
  const [got, setGot] = useState<{ of?: ContractView[]; map: Record<string, string> }>({ map: {} })
  useEffect(() => {
    if (!ws || !chain || !installed) return
    let live = true
    setGot({ of: installed, map: {} })
    for (const c of installed) {
      kindOf(c)?.summary?.(ws, chain, c).then((t) => { if (live) setGot((g) => (g.of === installed ? { of: installed, map: { ...g.map, [c.name]: t } } : g)) }, () => {})
    }
    return () => { live = false }
  }, [ws, chain?.id, installed])
  return got.of === installed ? got.map : {}
}

const card: CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, minHeight: 96, padding: 14, borderRadius: 14,
  font: 'inherit', textAlign: 'left', color: C.ink,
}
const wire: CSSProperties = { ...card, background: 'transparent', border: `1.5px dashed ${C.field}` }
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }
const small: CSSProperties = { fontSize: 12, color: C.placeholder }
const icon = (type: ContractType, ghost = false) => (
  <span aria-hidden="true" style={{ ...tile(type, 36, 10), ...(ghost ? { background: C.divider, color: C.faint } : {}) }}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[type].icon} /></svg>
  </span>
)
const PLUS = 'M12 5v14M5 12h14'

/**
 * The Contracts screen for `chain`: installed apps (`installed` once read, or `error`, e.g. the sign-in notice) in display
 * order, one per single (its label, `summaries` line and icon) and one per collection (its title and count; Other contracts has
 * the Custom look); `onOpen` gets the app id. Then, under Available, the kinds
 * `available` lists (no read needed) as wireframes with + Install, and Create your own last. A toggle (remembered)
 * shows All, Installed or Available. Without Deploy permission + Install is disabled, with why (`denied`, the chain's reason) as a note and on hover.
 */
export function AppsPage(p: {
  chain?: ChainRecord; installed?: ContractView[]; error?: string; market: Market; canInstall?: boolean; denied?: string
  summaries?: Record<string, string>
  onOpen(app: string): void; onInstall(kind: Kind): void; onCreate(): void; onMarket(): void
}) {
  const [shown, setShown] = useState(savedView)
  if (!p.chain) return <Empty title="No chain selected" text="Choose a chain to see its contracts." />
  const offer = available(p.chain, p.installed ?? [], p.market)
  const apps = p.installed && groupApps(p.installed, p.market)
  const pick = (v: Shown) => { setShown(v); saveView(v) }
  const label = (v: Shown) => (v === 'Installed' ? (apps ? `Installed ${apps.length}` : v) : v === 'Available' ? `Available ${offer.length}` : v)
  // undefined: still checking (no note yet); a read that stopped explains itself
  const can = p.canInstall === true
  const why = p.canInstall === false ? p.denied ?? `You don’t have Deploy permission on ${p.chain.name}.` : ''
  // a read that stopped (signed out) explains itself above; the reason stays on hover
  const note = p.error ? '' : why
  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>Contracts</h2>
        <div role="group" aria-label="Show" style={{ display: 'inline-flex', padding: 3, background: C.divider, borderRadius: R.md }}>
          {VIEWS.map((v) => (
            <button key={v} type="button" aria-pressed={v === shown ? 'true' : 'false'} onClick={() => pick(v)}
              style={{ padding: '6px 12px', border: 0, borderRadius: 8, font: 'inherit', fontSize: 13, cursor: 'pointer',
                ...(v === shown ? { background: '#FFFFFF', color: C.ink, fontWeight: 600, boxShadow: '0 1px 2px rgba(16,24,40,.06)' } : { background: 'transparent', color: C.muted }) }}>
              {label(v)}
            </button>
          ))}
        </div>
      </div>
      {shown !== 'Available' && <>
        {p.error && <p role="alert" style={{ margin: 0, padding: 14, borderRadius: R.md, background: C.errorBg, border: `1px solid ${C.errorBorder}`, fontSize: 14, color: C.error }}><Stopped t={p.error} /></p>}
        {apps && (apps.length
          ? <div style={grid}>
              {apps.map((e) => {
                const [name, sub] = 'single' in e ? [labelOf(p.installed!, e.app), [p.summaries?.[e.app], e.kind.name].filter(Boolean).join(' · ')] : [e.title, e.count]
                return (
                  <button key={e.app} type="button" className="card" onClick={() => p.onOpen(e.app)} style={{ ...card, background: '#FFFFFF', border: `1px solid ${C.field}`, cursor: 'pointer' }}>
                    <ContractIcon meta={'single' in e ? e.single.meta : undefined} kind={e.kind} size={36} /><b style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{name}</b><small style={small}>{sub}</small>
                  </button>
                )
              })}
            </div>
          : <p style={{ margin: 0, fontSize: 14, color: C.muted }}>No contracts yet</p>)}
      </>}
      {shown !== 'Installed' && (
        <section aria-label="Available" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, fontSize: 12, letterSpacing: '.06em', textTransform: 'uppercase', color: C.placeholder }}>
            <span>Available</span>
            <span style={{ flex: 1, height: 1, background: C.disabledBg }} />
            <button type="button" onClick={p.onMarket} style={{ border: 0, padding: 0, background: 'transparent', font: 'inherit', fontSize: 12, letterSpacing: 0, textTransform: 'none', color: C.accent, cursor: 'pointer' }}>Marketplace…</button>
          </div>
          {note && <p style={{ margin: 0, fontSize: 13, color: C.warn }}>{note}</p>}
          {p.market.error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere' }}>{p.market.error}</p>}
          <div style={grid}>
            {offer.map((k) => (
              <button key={`${k.source}:${k.id}`} type="button" disabled={!can} title={why || undefined} onClick={() => p.onInstall(k)} style={{ ...wire, cursor: can ? 'pointer' : 'default' }}>
                {icon(k.type, true)}<b style={{ fontSize: 14, color: C.faint }}>{k.name}</b>
                <small style={{ ...small, color: C.faint }}>{k.source === 'builtin' ? 'Built-in' : 'Marketplace'}</small>
                <span style={{ fontSize: 12, fontWeight: 600, color: can ? '#3538CD' : C.faint }}>+ Install</span>
              </button>
            ))}
            <button type="button" onClick={p.onCreate} style={{ ...wire, cursor: 'pointer' }}>
              <span aria-hidden="true" style={{ ...tile('Custom', 36, 10), background: C.divider, color: C.faint }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={PLUS} /></svg>
              </span>
              <b style={{ fontSize: 14, color: C.faint }}>Create your own</b><small style={{ ...small, color: C.faint }}>Write or fork a contract</small>
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
