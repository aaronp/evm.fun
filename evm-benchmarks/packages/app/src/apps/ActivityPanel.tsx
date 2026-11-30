// Block explorer: an app's activity, from its events (a scan of every transaction sent to it needs a worker route; later).
import type { EventView } from '@evmb/workspace'
import { unresolved } from '../contracts/ContractDetail'
import { card } from '../contracts/view'
import type { Resolved } from '../studio/resolve'
import { Stopped } from '../identity/IdentityCard'
import { C, FONT, short } from '../theme'

/** Each event, newest first as given: its name, the transaction that produced it (short hash, full on hover) and its block;
 * why not, when `resolved` has no ABI. */
export function ActivityPanel(p: { events?: EventView[]; error?: string; resolved?: Resolved }) {
  return (
    <section aria-label="Block explorer" style={card}>
      <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Block explorer</h3>
      {p.resolved && !('abi' in p.resolved) ? unresolved(p.resolved) : p.error ? <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}><Stopped t={p.error} /></p> : p.events && (p.events.length
        ? <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr style={{ color: C.muted, textAlign: 'left' }}><th style={{ fontWeight: 500, padding: 8 }}>Event</th><th style={{ fontWeight: 500, padding: 8 }}>Transaction</th><th style={{ fontWeight: 500, padding: 8 }}>Block</th></tr></thead>
            <tbody>
              {p.events.map((e, i) => (
                <tr key={`${e.tx}/${i}`} style={{ borderTop: `1px solid ${C.divider}` }}>
                  <td style={{ padding: 8, fontWeight: 600 }}>{e.name}</td>
                  <td title={e.tx} style={{ padding: 8, fontFamily: FONT.mono }}>{short(e.tx)}</td>
                  <td style={{ padding: 8, color: C.muted }}>Block {e.block}</td>
                </tr>
              ))}
            </tbody>
          </table>
        : <p style={{ margin: 0, fontSize: 14, color: C.muted }}>No activity yet</p>)}
    </section>
  )
}
