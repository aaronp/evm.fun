import { useState } from 'react'
import type { Address } from 'viem'
import type { SessionView } from '@evmb/workspace'
import { C, FONT, short } from '../theme'
import { alert, card, h3, muted, row, rows, small, useRun } from './IdentityCard'
import { expiryLabel, grantLabel, siteFor } from './view'
import { SignWith, chosen, type WalletOption } from '../wallets/SignWith'

const chip = { padding: '2px 7px', borderRadius: 6, background: '#F2F4F7', color: '#344054', fontSize: 11, fontWeight: 600 } as const

/**
 * A chain's sessions: each with its site (from the origins this browser approved, `sites`), key, grants, expiry and
 * Revoke, signed through the wallet chosen in Sign with (`signers`: the wallets holding one of the chain's keys).
 * `onRevoke` rejects with the message to show.
 */
export function SessionsCard(p: { sessions?: SessionView[]; sites: string[]; now: number; signers?: WalletOption[]; onRevoke(key: Address, signWith?: string): Promise<void> }) {
  const { busy, error, run } = useRun()
  const [by, setBy] = useState<string>()
  const signWith = chosen(p.signers ?? [], by)
  return (
    <section aria-label="Sessions" style={card}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 260px' }}>
          {h3('Sessions')}
          {muted('Sites you let use this chain, each with its own key and only the contracts you chose.')}
        </div>
        <SignWith options={p.signers ?? []} value={signWith} onChange={setBy} />
      </div>
      {!p.sessions ? muted('Reading…')
        : p.sessions.length === 0 ? muted('No sessions yet')
        : <div style={rows}>
            {p.sessions.map((s, i) => (
              <div key={s.key} style={row(i)}>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{siteFor(s, p.sites) ?? 'unknown site'}</span>
                  <span style={{ fontSize: 12, color: C.muted }}>
                    <span title={s.key} style={{ fontFamily: FONT.mono }}>{short(s.key)}</span> · {s.grants.map((g) => grantLabel(g, short)).join(', ')} · {expiryLabel(s.expiry, p.now)}
                  </span>
                </span>
                {s.revoked ? <span style={chip}>Revoked</span>
                  : <button type="button" onClick={() => run(() => p.onRevoke(s.key, signWith))} disabled={busy} aria-label={`Revoke ${short(s.key)}`} className="hov" style={small(!busy)}>Revoke</button>}
              </div>
            ))}
          </div>}
      {alert(error)}
    </section>
  )
}
