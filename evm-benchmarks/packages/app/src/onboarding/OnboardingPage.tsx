import { useEffect, useState } from 'react'
import type { Address, Hex } from 'viem'
import { VALID_FOR, codeHash, formatCode, type Workspace } from '@evmb/workspace'
import { C, ICONS } from '../theme'
import { cancelled, text, type Notice } from '../state'
import { CodeList, CodesHidden } from './CodeList'
import { IssueForm, card, type Issue } from './IssueForm'
import { codeLink, type CodeView, type Plain } from './view'
import { ONBOARDING_DESC } from '../apps/kinds'
import { SignWith, chosen, type WalletOption } from '../wallets/SignWith'

/** Issue and revoke signed through wallet `signWith` (undefined: the default), primed first, synchronously in the click. */
export const codeActions = (ws: Pick<Workspace, 'issueCode' | 'revokeCode'>, signWith: string | undefined, prime: (id?: string) => void) => ({
  issue: (o: Issue) => { prime(signWith); return ws.issueCode(o, signWith) },
  revoke: (hash: Hex) => { prime(signWith); return ws.revokeCode(hash, signWith) },
})

/**
 * The prototype's contract detail for an Onboarding (opened from Contracts): on root's, issue, list and revoke codes; on
 * another chain's (`notRoot`), a note that the server accepts codes only from root's.
 * Codes are read when the page
 * opens and after each issue or revoke; one signing action at a time, through the wallet chosen in Sign with (the
 * wallets holding a key of root's `me`, Onboarding's issuers, read for `contract`, the Onboarding contract).
 */
export function OnboardingPage(p: {
  workspace?: Pick<Workspace, 'issueCode' | 'codes' | 'revokeCode' | 'signers'>; issuer: boolean; chainName: string; contract: Address; notRoot?: boolean
  /** codes issued in this session, by hash; kept by the caller across visits */
  plain: Plain; onNotice(n: Notice): void; prime(id?: string): void
}) {
  const ws = p.workspace
  const issuer = p.issuer && !p.notRoot
  const [codes, setCodes] = useState<CodeView[]>([])
  const [signers, setSigners] = useState<WalletOption[]>([])
  const [by, setBy] = useState<string>()
  const signWith = chosen(signers, by)
  const [busy, setBusy] = useState(false)
  const [issued, setIssued] = useState<{ code: string; link: string }>()
  const warn = (e: unknown) => { if (!cancelled(e)) p.onNotice({ text: text(e), kind: 'warn' }) }
  const load = () => ws?.codes().then(setCodes, warn)
  useEffect(() => { if (issuer) void load() }, [ws, issuer])
  useEffect(() => { if (issuer) ws?.signers('root', p.contract).then(setSigners, () => setSigners([])) }, [ws, issuer, p.contract])
  const act = ws && codeActions(ws, signWith, p.prime)

  const issue = async (o: Issue) => {
    setBusy(true)
    try {
      const { code } = await act!.issue(o)
      p.plain.set(codeHash(code), code)
      setIssued({ code, link: codeLink(location.origin, location.pathname, code) })
      p.onNotice({ text: `Issued code ${formatCode(code)}, valid for ${VALID_FOR.find((v) => v.key === o.validFor)!.label}.`, kind: 'ok' })
      void load()
    } finally { setBusy(false) }
  }
  const revoke = (hash: Hex) => {
    setBusy(true)
    act!.revoke(hash).then(load, warn).finally(() => setBusy(false))
  }

  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '28px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={{ flex: 'none', display: 'grid', placeItems: 'center', width: 56, height: 56, borderRadius: 14, background: '#FDF2FA', color: '#C11574' }}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS.access} /></svg>
        </span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 260px' }}>
          <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>Onboarding</h2>
          <span style={{ fontSize: 14, color: C.muted }}>Access · {p.chainName}</span>
        </div>
        {issuer && <SignWith options={signers} value={signWith} onChange={setBy} />}
      </div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: C.text }}>{ONBOARDING_DESC}</p>
      {p.notRoot ? (
        <p style={{ margin: 0, padding: 14, borderRadius: 10, background: '#F5F8FF', border: '1px solid #C7D7FE', fontSize: 14, color: C.text }}>The server accepts codes only from root's Onboarding.</p>
      ) : issuer ? (
        <>
          <IssueForm busy={busy || !ws} codes={codes} issued={issued} onIssue={issue} onDismiss={() => setIssued(undefined)} />
          <CodeList codes={codes} plain={p.plain} now={Math.floor(Date.now() / 1000)} busy={busy} onRevoke={revoke} />
        </>
      ) : (
        <>
          <section style={{ ...card, gap: 16 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Issue an access code</h3>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: C.muted }}>Whoever enters the code can deploy a chain of their own, vouched for by Root.</p>
            </div>
            <p style={{ margin: 0, padding: 14, borderRadius: 10, background: '#FFFAEB', border: '1px solid #FEDF89', fontSize: 14, color: '#93370D' }}>Only people with this contract’s Issuer role can create or see codes.</p>
          </section>
          <CodesHidden />
        </>
      )}
    </div>
  )
}
