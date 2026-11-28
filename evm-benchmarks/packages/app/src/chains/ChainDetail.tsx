import { useEffect, useState, type ReactNode } from 'react'
import type { Address, Hex } from 'viem'
import type { AccessView, ChainRecord, Contact, Group, IdentityView, PendingAction, Ref, Role, SessionView } from '@evmb/workspace'
import { C, FONT, R, S, short } from '../theme'
import { AccessSection } from './AccessSection'
import { IdentityCard } from '../identity/IdentityCard'
import { SessionsCard } from '../identity/SessionsCard'
import { signers } from '../identity/SignDialog'
import { approvedSites } from '../identity/view'
import { MY_ACCESS, STATUS, ago, badge, byOther, glyph, initials, roleLabel } from './view'

const card = { display: 'flex', flexDirection: 'column', gap: 16, padding: 24, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 } as const
const h3 = (t: string) => <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t}</h3>
const state = (o: { title: string; text?: string; tone: { bg: string; border: string; title?: string }; action?: ReactNode }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: 16, borderRadius: R.lg, background: o.tone.bg, border: `1px solid ${o.tone.border}` }}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 260px' }}>
      <span style={{ fontSize: 15, fontWeight: 600, color: o.tone.title }}>{o.title}</span>
      {o.text && <span style={{ fontSize: 13, lineHeight: 1.5, color: o.tone.title ? C.text : C.muted }}>{o.text}</span>}
    </div>
    {o.action}
  </div>
)

/**
 * The prototype's chain detail, General and Deployment only. A deployed chain is followed (kept in sync) while this
 * is open. `onSave` rejects with the message to show (e.g. a taken name).
 * A shared chain: `readable`/`role` as read for it (undefined while unknown), or the `error` that read gave;
 * `onForget` removes it from this browser. It isn't followed.
 * A cloud chain (not root) whose `access` says I'm its admin shows Who has access; `onAccess` adds (with a role) or
 * removes an address, rejecting with the message to show; `onGrant` gives a contact or group (from `contacts`/`groups`) a role.
 * After it, Identity (a local chain's says it needs the cloud; a cloud chain's once its access is read) and, once set
 * up, Sessions: `identity` as read (`v` undefined while unknown, null when not set up, `'unsupported'` on a chain that predates sessions); `onSetupIdentity`/`onRevokeSession` reject with the message to show.
 * Revoke is signed under Sign with (keys this browser holds, `held`; the others too when `groupAdmin`), sent with `onSubmitSigned` when it needs pasting.
 */
export function ChainDetail(p: {
  chain: ChainRecord; me?: string; busy?: boolean; onSave(name: string, desc: string): Promise<void>; onDeploy(): void; onRetry(): void
  follow?(id: string): () => void
  role?: Role; readable?: boolean; error?: string; onForget?(): void
  access?: AccessView; onAccess?(address: string, role?: 'read' | 'write'): Promise<void>
  contacts?: Contact[]; groups?: Group[]; held?: Address[]; onGrant?(ref: Ref, role: 'read' | 'write'): Promise<void>
  identity?: { v?: IdentityView | null | 'unsupported'; sessions?: SessionView[]; error?: string }
  onSetupIdentity?(deviceName: string): Promise<void>; onRevokeSession?(key: Address, by?: Address): Promise<PendingAction | void>
  groupAdmin?: boolean; onSubmitSigned?(p: PendingAction, sig: Hex): Promise<void>
}) {
  const c = p.chain
  const deployed = c.status === 'deployed'
  const shared = c.status === 'shared'
  // its deploy was sent by another key (its grant is that key's): only that key can retry it
  const other = byOther(c, p.me)
  useEffect(() => (deployed ? p.follow?.(c.id) : undefined), [c.id, deployed])
  const [name, setName] = useState(c.name)
  const [desc, setDesc] = useState(c.desc)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const unchanged = name === c.name && desc === c.desc
  const save = () => {
    setSaving(true)
    p.onSave(name, desc).then(() => { setName(name.trim()); setDesc(desc.trim()); setError('') }, (e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setSaving(false))
  }
  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '28px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={glyph(c.id, 56)}>{initials(c.name)}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 260px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>{c.name}</h2>
            <span style={badge(c.status)}>{STATUS[c.status].label}</span>
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: C.muted }}>
            <span style={{ fontFamily: FONT.mono }}>{c.id}</span>
            {shared ? p.role && <span>You: {roleLabel(p.role)}</span>
              : <span>{other ? `Deployed by another key (${short(c.by!)})` : `You: ${MY_ACCESS}`}</span>}
          </div>
        </div>
      </section>

      <section style={card}>
        {h3('General')}
        <label style={S.label}>Name
          <input type="text" value={name} onChange={(e) => { setName(e.target.value); setError('') }} style={S.input} />
        </label>
        <label style={S.label}>Description
          <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} style={S.input} />
        </label>
        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}>{error}</p>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" onClick={save} disabled={unchanged || saving} style={S.primary(!unchanged && !saving)}>Save changes</button>
          {shared && <button type="button" onClick={p.onForget} className="hov" style={S.secondary(true)}>Remove from this browser</button>}
        </div>
      </section>

      {(shared || deployed) && p.error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}>{p.error}</p>}
      {/* nothing until the read says it's readable: a pending or cancelled read isn't access */}
      {shared && !p.error && (p.readable === false
        ? state({ title: 'Your key can’t read this chain any more.', tone: { bg: '#FFFAEB', border: '#FEDF89', title: '#93370D' } })
        : p.readable && <p style={{ margin: 0, padding: 16, borderRadius: R.lg, background: '#F5F8FF', border: '1px solid #C7D7FE', fontSize: 14, color: C.text }}>Shared with you. It lives in the cloud.</p>)}

      {!shared && <section style={card}>
        {h3('Deployment')}
        {c.status === 'local' && state({
          title: 'Local only', text: 'This chain lives in this browser. Deploy it to the cloud to give people and devices access.',
          tone: { bg: '#F9FAFB', border: '#EAECF0' },
          action: <button type="button" onClick={p.onDeploy} style={S.primary(true)}>Deploy chain…</button>,
        })}
        {c.status === 'unfinished' && state({
          title: 'Unfinished',
          text: other ? `Deployed by another key (${short(c.by!)}); switch to that key to retry. The chain wasn't created: ${c.error ?? ''}` : `Your code was accepted but the chain wasn't created: ${c.error ?? ''}`,
          tone: { bg: '#FFFAEB', border: '#FEDF89', title: '#93370D' },
          action: other ? undefined : <button type="button" onClick={p.onRetry} disabled={p.busy} style={S.primary(!p.busy)}>Retry</button>,
        })}
        {deployed && state({
          title: 'Deployed and syncing', text: `Deployed ${c.deployedAt === undefined ? '' : ago(Date.now(), c.deployedAt)}`,
          tone: { bg: '#F6FEF9', border: '#ABEFC6', title: '#054F31' },
        })}
        {/* the deploy's copy of the local chain's names failed: retry copies only the missing ones */}
        {deployed && c.error?.startsWith('names not copied') && state({
          title: c.error, tone: { bg: '#FFFAEB', border: '#FEDF89', title: '#93370D' },
          text: other ? `Deployed by another key (${short(c.by!)}); switch to that key to retry.` : undefined,
          action: other ? undefined : <button type="button" onClick={p.onRetry} disabled={p.busy} style={S.primary(!p.busy)}>Retry copying names</button>,
        })}
      </section>}

      {(deployed || shared) && c.id !== 'root' && p.access?.me === 'admin' && p.onAccess
        && <AccessSection id={c.id} access={p.access} me={p.me} onChange={p.onAccess} contacts={p.contacts} groups={p.groups} held={p.held} onGrant={p.onGrant} />}
      {c.id !== 'root' && p.onSetupIdentity && (c.status === 'local' || ((deployed || shared) && p.access))
        && <IdentityCard local={c.status === 'local'} identity={p.identity?.v} error={p.identity?.error} admin={p.access?.me === 'admin'} onSetup={p.onSetupIdentity} />}
      {typeof p.identity?.v === 'object' && p.identity.v?.on && p.onRevokeSession
        && <SessionsCard sessions={p.identity.sessions} sites={approvedSites()} now={Date.now()} signers={signers(p.identity.v.keys, p.held ?? [], p.me as Address | undefined, p.groupAdmin && !!p.onSubmitSigned)}
          onRevoke={p.onRevokeSession} onSubmitSigned={p.onSubmitSigned} />}
    </div>
  )
}
