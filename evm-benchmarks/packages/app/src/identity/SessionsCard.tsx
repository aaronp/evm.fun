import { useState } from 'react'
import type { Address, Hex } from 'viem'
import type { PendingAction, SessionView } from '@evmb/workspace'
import { C, FONT, short } from '../theme'
import { alert, card, h3, muted, row, rows, small, useRun } from './IdentityCard'
import { SignWith, useSign, type Signer } from './SignDialog'
import { expiryLabel, grantLabel, siteFor } from './view'

const chip = { padding: '2px 7px', borderRadius: 6, background: '#F2F4F7', color: '#344054', fontSize: 11, fontWeight: 600 } as const

/**
 * A chain's sessions: each with its site (from the origins this browser approved, `sites`), key, grants, expiry and,
 * when one of the chain's keys can sign (`signers`, see `signers()`), Revoke, signed by the one chosen under Sign with. `onRevoke`
 * rejects with the message to show; its PendingAction (a key this browser doesn't hold) opens the sign dialog, sent with `onSubmitSigned`.
 */
export function SessionsCard(p: {
  sessions?: SessionView[]; sites: string[]; now: number; signers: Signer[]
  onRevoke(key: Address, by?: Address): Promise<PendingAction | void>; onSubmitSigned?(p: PendingAction, sig: Hex): Promise<void>
}) {
  const { busy, error, run } = useRun()
  const [chosen, setChosen] = useState<Address>()
  const { sign, dialog } = useSign(p.onSubmitSigned)
  const by = (p.signers.find((o) => o.key === chosen) ?? p.signers[0])?.key
  const canRevoke = p.signers.length > 0
  return (
    <section aria-label="Sessions" style={card}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {h3('Sessions')}
        {muted('Sites you let use this chain, each with its own key and only the contracts you chose.')}
      </div>
      {p.sessions?.some((s) => !s.revoked) && <SignWith options={p.signers} value={by} disabled={busy} onChange={setChosen} />}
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
                  : canRevoke && <button type="button" onClick={() => run(() => sign(p.onRevoke(s.key, by)))} disabled={busy} aria-label={`Revoke ${short(s.key)}`} className="hov" style={small(!busy)}>Revoke</button>}
              </div>
            ))}
          </div>}
      {alert(error)}
      {dialog}
    </section>
  )
}
