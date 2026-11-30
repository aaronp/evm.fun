// The Wallets section: the registered wallets (the list) and the selected one's keys, Generate and Import (the detail).
import { useEffect, useState } from 'react'
import type { KeyGroupView } from '@evmb/workspace'
import type { Mechanism } from '@evmb/keys'
import type { KeyInfo, Wallet } from '@mychain/signer'
import { glyph, initials } from '../chains/view'
import { alert, card, h3, muted } from '../identity/IdentityCard'
import { Table } from '../keygroups/Table'
import { cancelled, text } from '../state'
import { C, FONT, R, S, short } from '../theme'
import { GenerateButton } from '../keys/GenerateButton'
import { mechanismOfLabel } from '../keys/protection'
import { ProtectionIcon } from '../keys/ProtectionIcon'
import { keyRows, walletError, type KeyRow } from './view'

type Listed = { id: string; label: string }

/** A key row's Key cell: the short address, then the wallet's label for it (This browser: its protection), muted. */
export const keyCell = (r: KeyRow) => <span style={{ display: 'inline-flex', gap: 8, alignItems: 'baseline' }}>
  <span title={r.address} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.address)}</span>
  {r.label && <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 13, color: C.muted }}>
    {mechanismOfLabel(r.label) && <ProtectionIcon m={mechanismOfLabel(r.label)!} size={14} />}{r.label}</span>}
</span>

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
  chain?: string; groups?: KeyGroupView[]; groupsError?: string; onLoadGroups?(): void
}) {
  const [keys, setKeys] = useState<KeyInfo[]>()
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  const { generator, store } = p.wallet
  const algorithms = generator?.algorithms ?? []
  const [algorithm, setAlgorithm] = useState(algorithms[0] ?? '')
  const read = (show = (e: unknown) => (cancelled(e) ? '' : text(e))) => p.wallet.keys().then((k) => { setKeys(k); setError('') }, (e) => setError(show(e)))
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
  const key = { title: 'Key', cell: keyCell }
  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '28px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={glyph(p.id, 56)}>{initials(p.label)}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 260px', minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>{p.label}</h2>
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
          : <Table rows={rows} empty={`${p.label} holds no keys it can list.`} columns={p.groups ? [key,
              { title: 'Algorithm', cell: (r) => r.algorithm },
              { title: 'Name', cell: (r) => r.name === 'unregistered' ? <span style={{ color: C.muted }}>{r.name}</span> : r.name },
              { title: `In key groups (${p.chain})`, cell: (r) => r.groups },
            ] : [key]} />}
      </section>
    </div>
  )
}
