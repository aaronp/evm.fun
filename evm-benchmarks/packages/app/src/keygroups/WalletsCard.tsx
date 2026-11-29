import { useState } from 'react'
import type { KeyInfo } from '@mychain/signer'
import { card, h3, muted, alert, row, rows as rowsStyle, small } from '../identity/IdentityCard'
import { text } from '../state'
import { C, FONT, short } from '../theme'
import { Table } from './Table'

/**
 * The registered wallets (`rows`: from `walletRows`) with how many of this chain's keys each holds (`Reading…` until the groups are read); Show keys lists the
 * keys a wallet itself holds, read by `onKeys` (which primes a popup wallet, so it's called in the click); Open in Wallets (`onOpen`) goes to its page.
 */
export function WalletsCard(p: { rows: { id: string; label: string; onChain?: number }[]; onKeys(id: string): Promise<KeyInfo[]>; onOpen?(id: string): void }) {
  const [shown, setShown] = useState<{ id: string; keys?: KeyInfo[]; error?: string }>()
  const show = (id: string) => {
    setShown({ id })
    const still = (s?: { id: string }) => s?.id === id
    p.onKeys(id).then((keys) => setShown((s) => (still(s) ? { id, keys } : s)), (e) => setShown((s) => (still(s) ? { id, error: text(e) } : s)))
  }
  const label = p.rows.find((r) => r.id === shown?.id)?.label
  return (
    <section aria-label="Wallets" style={card}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {h3('Wallets')}
        {muted('The wallets set up in this app, and how many of this chain’s keys each holds.')}
      </div>
      <Table rows={p.rows} empty="No wallets are set up." columns={[
        { title: 'Wallet', cell: (r) => <span style={{ fontWeight: 600 }}>{r.label}</span> },
        { title: 'Id', cell: (r) => <span style={{ fontFamily: FONT.mono, fontSize: 13 }}>{r.id}</span> },
        { title: 'Keys on this chain', cell: (r) => r.onChain ?? 'Reading…' },
        { title: '', cell: (r) => <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => show(r.id)} aria-label={`Show keys in ${r.label}`} className="hov" style={small(true)}>Show keys</button>
          {p.onOpen && <button type="button" onClick={() => p.onOpen!(r.id)} aria-label={`Open ${r.label} in Wallets`} className="hov" style={small(true)}>Open in Wallets</button>}
        </span> },
      ]} />
      {shown && <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>Keys in {label}</span>
        {shown.error ? alert(shown.error)
          : !shown.keys ? muted('Reading the wallet’s keys…')
          : shown.keys.length === 0 ? muted(`${label} holds no keys it can list.`)
          : <div style={rowsStyle}>
              {shown.keys.map((k, i) => (
                <div key={k.address} style={row(i)}>
                  {k.label && <span style={{ fontSize: 14, fontWeight: 600 }}>{k.label}</span>}
                  <span title={k.address} style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{short(k.address)}</span>
                </div>
              ))}
            </div>}
      </div>}
    </section>
  )
}
