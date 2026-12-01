// The Wallets section: the registered wallets (the list) and the selected one's keys, Generate and Import (the detail).
import { useEffect, useRef, useState } from 'react'
import type { KeyGroupView, KeyUse } from '@evmb/workspace'
import type { Mechanism } from '@evmb/keys'
import type { Address } from 'viem'
import type { KeyInfo, Wallet } from '@mychain/signer'
import { glyph, initials } from '../chains/view'
import { alert, card, h3, muted } from '../identity/IdentityCard'
import { Table } from '../keygroups/Table'
import { NavLink } from '../shell/NavLink'
import { cancelled, text } from '../state'
import { C, FONT, R, S, short } from '../theme'
import { GenerateButton } from '../keys/GenerateButton'
import { DeleteKeyModal, KeyDetail, LAST_KEY } from './KeyDetail'
import { protectionCell } from './protectionCell'
import { keyRows, walletError, type KeyRow } from './view'

type Listed = { id: string; label: string }

/** Copies `value`; a tick for a moment after. */
function CopyButton(p: { value: string }) {
  const [done, setDone] = useState(false)
  const copy = () => void navigator.clipboard?.writeText(p.value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => {})
  return (
    <button type="button" onClick={copy} aria-label={`Copy ${p.value}`} title={done ? 'Copied' : 'Copy'} className="hov"
      style={{ display: 'inline-grid', placeItems: 'center', width: 26, height: 26, padding: 0, border: 0, borderRadius: 6, background: 'transparent', color: done ? C.text : C.muted, cursor: 'pointer' }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {done ? <path d="M20 6 9 17l-5-5" /> : <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></>}
      </svg>
    </button>
  )
}

/** A key row's Key cell: the short address and a copy button for the full one. */
export const keyCell = (r: KeyRow) => <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
  <span title={r.address} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.address)}</span>
  <CopyButton value={r.address} />
</span>

/** A row's trash button (shown on hover, see `.row-action`); disabled for the last key. */
export function DeleteButton(p: { address: string; last: boolean; onClick(): void }) {
  return (
    <button type="button" onClick={p.onClick} disabled={p.last} aria-label={`Delete ${p.address}`} title={p.last ? LAST_KEY : 'Delete key'} className="hov"
      style={{ display: 'inline-grid', placeItems: 'center', width: 28, height: 28, padding: 0, border: 0, borderRadius: 6, background: 'transparent', color: p.last ? C.muted : C.error, cursor: p.last ? 'not-allowed' : 'pointer' }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6M10 11v6M14 11v6" />
      </svg>
    </button>
  )
}

/** The keys table: with `onOpen` and `onAsk` (only where keys can be deleted) rows open the drawer and show a hover trash button. */
export function KeysTable(p: { rows: KeyRow[]; label: string; chain?: string; withGroups: boolean; open?: Address; onOpen?(a: Address): void; onAsk?(a: Address): void
  /** a column per chain (`uses`: where each key is used, by lowercase address): the header links to the chain, each cell
   * names the key's entry there (or `not registered`) and links to it in Key entries */
  uses?: Record<string, KeyUse[]> }) {
  const chains = [...new Map(Object.values(p.uses ?? {}).flat().map((u) => [u.chain, u.name])).entries()]
  // Protection only when the wallet labels its keys (This browser: how each is protected)
  const columns = [{ title: 'Key', cell: keyCell }, ...(p.rows.some((r) => r.label) ? [{ title: 'Protection', cell: protectionCell }] : []), ...(p.withGroups ? [
    { title: 'Algorithm', cell: (r: KeyRow) => r.algorithm },
    { title: 'Name', cell: (r: KeyRow) => r.name === 'unregistered' ? <span style={{ color: C.muted }}>{r.name}</span> : r.name },
    { title: `In key groups (${p.chain})`, cell: (r: KeyRow) => r.groups },
  ] : []), ...chains.map(([id, name]) => ({ key: `chain:${id}`, title: <NavLink to={{ s: 'chains', on: id }}>{name}</NavLink>, cell: (r: KeyRow) => {
    const e = p.uses?.[r.address.toLowerCase()]?.find((u) => u.chain === id)?.entry
    return <NavLink to={{ s: 'contracts', on: id, app: 'keys', sel: r.address.toLowerCase() }}>{e ? e.name || '—' : <span style={{ color: C.muted }}>not registered</span>}</NavLink>
  } }))]
  return <Table rows={p.rows} columns={columns} empty={`${p.label} holds no keys it can list.`}
    {...(p.onOpen && p.onAsk ? { onSelect: (r: KeyRow) => p.onOpen!(r.address), selected: (r: KeyRow) => r.address === p.open,
      rowAction: (r: KeyRow) => <DeleteButton address={r.address} last={p.rows.length < 2} onClick={() => p.onAsk!(r.address)} /> } : {})} />
}

/** The wallet's name as the page heading; with `onRename`, a pencil (on hover or focus) edits it in place: Enter or leaving saves, Escape cancels. */
function WalletName(p: { label: string; onRename?(name: string): void }) {
  const [editing, setEditing] = useState<string>()
  const done = useRef(false) // Escape (or a save) already ended this edit: the blur that follows doesn't save
  const h2 = { margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' } as const
  if (editing !== undefined) {
    const save = () => { if (done.current) return; done.current = true; setEditing(undefined); if (editing.trim() !== p.label) p.onRename!(editing) }
    return <input aria-label="Wallet name" autoFocus value={editing} onChange={(e) => setEditing(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { done.current = true; setEditing(undefined) } }} style={{ ...S.input, ...h2, padding: '2px 8px' }} />
  }
  return (
    <div className="hover-reveal" style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <h2 style={h2}>{p.label}</h2>
      {p.onRename && <button type="button" aria-label="Rename" title="Rename (on this device)" onClick={() => { done.current = false; setEditing(p.label) }} className="row-action hov"
        style={{ display: 'inline-grid', placeItems: 'center', width: 28, height: 28, padding: 0, border: 0, borderRadius: 6, background: 'transparent', color: C.muted, cursor: 'pointer' }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>}
    </div>
  )
}

/** The second tier for Wallets: the wallets the app registers, `selected` marked. */
export function WalletList(p: { wallets: Listed[]; selected: string; onPick(id: string): void }) {
  return (
    <aside aria-label="Wallets list" style={{ flex: '0 0 300px', display: 'flex', flexDirection: 'column', gap: 2, padding: 12, background: '#F5F8FF', borderRight: `1px solid ${C.border}`, overflowY: 'auto' }}>
      <h2 style={{ margin: '12px 12px 4px', fontSize: 12, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: C.muted }}>Your wallets</h2>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {p.wallets.map((w) => {
          const on = w.id === p.selected
          return (
            <li key={w.id}>
              <button type="button" onClick={() => p.onPick(w.id)} aria-current={on ? 'true' : 'false'}
                style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 48, padding: '7px 10px', borderRadius: R.md, font: 'inherit', color: C.ink, cursor: 'pointer', ...(on ? { background: '#FFFFFF', border: '1px solid #C7D7FE', boxShadow: '0 1px 2px rgba(16,24,40,.06)' } : { background: 'transparent', border: '1px solid transparent' }) }}>
                <span aria-hidden="true" style={glyph(w.id, 30)}>{initials(w.label)}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 500, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{w.label}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}

/**
 * A wallet's page: its keys (`wallet.keys()`; a popup wallet's (`connects`) after Connect, which `prime`s in the click),
 * named from `chain`'s key groups (`groups`; `onLoadGroups` reads them when unread), and Generate / Import… where the
 * wallet offers them (a popup wallet primed in the click). The keys are re-read after either.
 */
export function WalletPage(p: {
  id: string; label: string; wallet: Wallet; connects: boolean; prime(): void
  /** This browser's Generate: the protection the split button shows and remembers */
  protection?: { value: Mechanism; onChange(m: Mechanism): void }
  /** forget a key (only for the wallet the app owns): its rows open a drawer with Delete key */
  onDelete?(a: Address): Promise<void>
  chain?: string; groups?: KeyGroupView[]; groupsError?: string; onLoadGroups?(): void
  /** name this wallet on this device (blank: its own name) */
  onRename?(name: string): void
  /** This browser: a key's drawer changes its protection and shows where it's used */
  onReprotect?(a: Address, m: Mechanism): Promise<void>
  keyUse?(a: Address): Promise<KeyUse[]>
  /** each read of the keys (after Connect, Generate, Import), so the Current key picker lists a new key at once */
  onKeys?(keys: KeyInfo[]): void
}) {
  const [keys, setKeys] = useState<KeyInfo[]>()
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Address>()
  const [asking, setAsking] = useState<Address>()
  const { generator, store } = p.wallet
  const algorithms = generator?.algorithms ?? []
  const [algorithm, setAlgorithm] = useState(algorithms[0] ?? '')
  const read = (show = (e: unknown) => (cancelled(e) ? '' : text(e))) => p.wallet.keys().then((k) => { setKeys(k); setError(''); p.onKeys?.(k) }, (e) => setError(show(e)))
  useEffect(() => { if (!p.connects) void read() }, [])
  const connect = () => { p.prime(); void read((e) => walletError(e, p.label)) }
  // primed first thing in the click (a popup wallet opens then), then the wallet's own screen
  const add = (make: () => Promise<KeyInfo>) => {
    if (p.connects) p.prime()
    setBusy(true); setError(''); setDone('')
    make().then((k) => { setDone(`Added ${short(k.address)}.`); return read() }, (e) => setError(walletError(e, p.label))).finally(() => setBusy(false))
  }
  const ready = !p.connects || keys !== undefined
  const rows = keyRows(keys ?? [], p.groups)
  // where each key is used, one column per chain (keyUse: one entry read and one index read per chain)
  const [uses, setUses] = useState<Record<string, KeyUse[]>>()
  const addrs = (keys ?? []).map((k) => k.address.toLowerCase()).join()
  useEffect(() => {
    if (!p.keyUse || !keys?.length) return setUses(undefined)
    let live = true
    Promise.all(keys.map((k) => p.keyUse!(k.address).then((u) => [k.address.toLowerCase(), u] as const)))
      .then((all) => { if (live) setUses(Object.fromEntries(all)) }, () => { if (live) setUses(undefined) })
    return () => { live = false }
  }, [addrs, p.keyUse])
  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '28px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={glyph(p.id, 56)}>{initials(p.label)}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 260px', minWidth: 0 }}>
          <WalletName label={p.label} onRename={p.onRename} />
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: C.muted }}>
            <span style={{ fontFamily: FONT.mono }}>{p.id}</span>
            {p.connects && <span>Opens in a popup</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {!ready && <button type="button" onClick={connect} style={S.primary(true)}>Connect</button>}
          {ready && generator && <>
            {algorithms.length > 1
              ? <select aria-label="Algorithm" value={algorithm} onChange={(e) => setAlgorithm(e.target.value)} style={S.input}>
                  {algorithms.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              : <span aria-label="Algorithm" style={{ fontFamily: FONT.mono, fontSize: 13, color: C.muted }}>{algorithm}</span>}
            {p.protection
              ? <GenerateButton value={p.protection.value} onChange={p.protection.onChange} busy={busy} onGenerate={() => add(() => generator.generate({ algorithm }))} />
              : <button type="button" disabled={busy} onClick={() => add(() => generator.generate({ algorithm }))} className="hov" style={S.secondary(!busy)}>Generate</button>}
          </>}
          {ready && store && <button type="button" disabled={busy} onClick={() => add(() => store.import())} className="hov" style={S.secondary(!busy)}>Import…</button>}
        </div>
      </section>

      <section aria-label="Keys" style={card}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {h3('Keys')}
          {muted(p.chain ? `The keys ${p.label} holds, as ${p.chain}’s key groups name them.` : `The keys ${p.label} holds. Pick a chain to see its key groups’ names for them.`)}
        </div>
        {error === 'Cancelled.' ? muted(error) : alert(error)}
        {done && <p role="status" style={{ margin: 0, fontSize: 13, color: C.text }}>{done}</p>}
        {p.groupsError ? alert(p.groupsError)
          : p.chain && !p.groups && p.onLoadGroups && <div><button type="button" onClick={p.onLoadGroups} className="hov" style={S.secondary()}>Show key groups</button></div>}
        {!ready ? muted(`Connect to read ${p.label}’s keys.`)
          : keys === undefined ? muted('Reading the wallet’s keys…')
          : <KeysTable rows={rows} label={p.label} chain={p.chain} withGroups={!!p.groups} uses={uses} open={open} onOpen={p.onDelete && setOpen} onAsk={p.onDelete && setAsking} />}
      </section>
      {p.onDelete && asking && <DeleteKeyModal address={asking} groups={p.groups} chain={p.chain} onDelete={(a) => p.onDelete!(a).then(() => read())}
        onDone={() => { if (open === asking) setOpen(undefined); setAsking(undefined) }} onClose={() => setAsking(undefined)} />}
      {p.onDelete && open && rows.find((r) => r.address === open) && <KeyDetail row={rows.find((r) => r.address === open)!} groups={p.groups} chain={p.chain} canDelete={rows.length > 1}
        onDelete={(a) => p.onDelete!(a).then(() => read())} onClose={() => setOpen(undefined)} keyUse={p.keyUse}
        onReprotect={p.onReprotect && ((a, m) => p.onReprotect!(a, m).then(() => read()))} />}
    </div>
  )
}
