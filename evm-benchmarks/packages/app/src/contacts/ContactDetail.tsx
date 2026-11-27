import { useState, type CSSProperties, type ReactNode } from 'react'
import type { Address } from 'viem'
import { SELF_ID, checkContactName, checkKey, effectiveKeys, groupsOf, keyListJson, type Contact, type Group } from '@evmb/workspace'
import { Modal } from '../shell/Modal'
import type { Notice } from '../state'
import { C, FONT, ICONS, R, S, short } from '../theme'
import { ago, plural } from '../chains/view'
import { avatar } from './ContactsList'
import { fetchStatus, heldLabel, initials, keysLabel, myKeys } from './view'

export type Access = { chainId: string; name: string; role: string }

const text = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const page: CSSProperties = { maxWidth: 880, margin: '0 auto', padding: '28px 24px 64px', display: 'flex', flexDirection: 'column', gap: 16 }
export const head: CSSProperties = { display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }
export const card = (gap: number): CSSProperties => ({ display: 'flex', flexDirection: 'column', gap, padding: 20, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 })
export const h3 = (t: string) => <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t}</h3>
export const nameInput: CSSProperties = { minHeight: 48, padding: '0 12px', border: `1px solid ${C.field}`, borderRadius: R.md, font: 'inherit', fontSize: 20, fontWeight: 600, color: C.ink, background: '#FFFFFF' }
export const danger: CSSProperties = { minHeight: 44, padding: '0 16px', border: '1px solid #FDA29B', borderRadius: R.md, background: '#FFFFFF', font: 'inherit', fontSize: 14, fontWeight: 600, color: C.error, cursor: 'pointer' }
export const select: CSSProperties = { minHeight: 44, padding: '0 10px', border: `1px solid ${C.field}`, borderRadius: R.md, background: '#FFFFFF', font: 'inherit', fontSize: 14, color: C.ink, maxWidth: 360 }
export const list: CSSProperties = { display: 'flex', flexDirection: 'column', border: '1px solid #EAECF0', borderRadius: R.lg }
/** The prototype's S.divided. */
export const divided = (i: number): CSSProperties => ({ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 14px', ...(i > 0 && { borderTop: '1px solid #EAECF0' }) })
export const alert = (t: string) => t && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}>{t}</p>
export const x = (size: number, stroke: string, width = 2) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round"><path d={ICONS.close} /></svg>
)
export const removeBtn = (label: string, run: () => void, disabled = false) => (
  <button type="button" onClick={run} disabled={disabled} aria-label={label} className="hov" style={{ width: 36, height: 36, border: 0, borderRadius: R.sm, background: 'transparent', display: 'grid', placeItems: 'center', cursor: 'pointer' }}>{x(16, C.muted)}</button>
)
const seg = (on: boolean): CSSProperties => ({
  minHeight: 36, padding: '0 12px', border: 0, borderRadius: R.sm, font: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer',
  ...(on ? { background: '#FFFFFF', color: C.ink, boxShadow: '0 1px 2px rgba(16,24,40,.12)' } : { background: 'transparent', color: C.muted }),
})
const fetchTone = (warn: boolean): CSSProperties => ({
  padding: '12px 14px', borderRadius: R.md, fontSize: 13, fontWeight: 500,
  ...(warn ? { background: '#FFFAEB', color: C.warn, border: '1px solid #FEDF89' } : { background: '#ECFDF3', color: '#067647', border: '1px solid #ABEFC6' }),
})
const keyIcon = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={C.muted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS.access} /></svg>

/** The prototype's Has access to card; a row opens that chain. */
export function AccessCard(p: { access?: Access[]; onOpenChain(id: string): void }) {
  return (
    <section style={card(10)}>
      {h3('Has access to')}
      {p.access?.map((a) => (
        <button key={a.chainId} type="button" onClick={() => p.onOpenChain(a.chainId)} className="hov" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, minHeight: 40, padding: '0 8px', border: 0, borderRadius: R.sm, background: 'transparent', font: 'inherit', fontSize: 14, color: C.ink, cursor: 'pointer', textAlign: 'left' }}>
          <span style={{ fontWeight: 600 }}>{a.name}</span><span style={{ color: C.muted }}>{a.role}</span>
        </button>
      ))}
      {p.access?.length === 0 && <span style={{ fontSize: 13, color: C.muted }}>No chains yet</span>}
    </section>
  )
}

/** The prototype's Delete button and its confirm modal; `onDelete` rejects with the message to show. */
export function DeleteButton(p: { name: string; onDelete(): Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirm = () => {
    setBusy(true)
    p.onDelete().catch((e) => { setError(text(e)); setBusy(false) })
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={danger}>Delete</button>
      {open && (
        <Modal title={`Delete ${p.name}?`} intro="They’ll lose any chain access and contract roles given to them directly. This can’t be undone."
          cancelLabel="Keep it" confirmLabel="Delete" canConfirm={!busy} canClose={!busy} error={error} onConfirm={confirm} onClose={() => setOpen(false)} />
      )}
    </>
  )
}

/**
 * The prototype's person pane (personVm), for a person, a device or You. Each change saves the whole contact (or a
 * group, for join/leave); handlers reject with the message to show. You also lists the keys held in this browser
 * (`held`) first, with an editable label kept in `heldLabels`, and has Generate key, Import key… and Copy my keys;
 * then `chainKeys` (the selected chain's `me` keys).
 */
export function ContactDetail(p: {
  contact: Contact; contacts: Contact[]; groups: Group[]; held: Address[]; access?: Access[]
  onSave(c: Contact): Promise<void>; onSaveGroup(g: Group): Promise<void>; onDelete(): Promise<void>; onFetch(): Promise<void>
  onOpenChain(id: string): void; onNotice(n: Notice): void; onGenerate?(): void; onImport?(): void; chainKeys?: ReactNode
}) {
  const c = p.contact
  const self = c.id === SELF_ID
  const isUrl = c.source === 'url'
  const keys = effectiveKeys(c)
  const held = self ? p.held : []
  const now = Date.now()
  const [name, setName] = useState(c.name)
  const [nameErr, setNameErr] = useState('')
  const [label, setLabel] = useState('')
  const [value, setValue] = useState('')
  const [keyErr, setKeyErr] = useState('')
  const [url, setUrl] = useState(c.url)
  const [urlErr, setUrlErr] = useState('')
  const [busy, setBusy] = useState(false)
  const run = (fn: () => Promise<void>, fail: (t: string) => void) => { setBusy(true); fn().catch((e) => fail(text(e))).finally(() => setBusy(false)) }
  const save = (next: Contact, fail = setNameErr) => run(() => p.onSave(next), fail)

  const groups = groupsOf(c.id, p.groups)
  const joinable = p.groups.filter((g) => !g.members.includes(c.id))
  const count = self ? myKeys(c, held).length : keys.length // held addresses the list also has count once
  const summary = keysLabel(count) + (isUrl ? ' from a URL' : '') + ' · ' + plural(groups.length, 'group', 'groups') + ' · access to ' + plural(p.access?.length ?? 0, 'chain', 'chains')
  const status = fetchStatus(c, now)
  const nameUnchanged = name.trim() === c.name

  const saveName = () => {
    const err = checkContactName(p.contacts, name, c.id)
    if (err) return setNameErr(err)
    setNameErr('')
    save({ ...c, name: name.trim() })
  }
  const addKey = () => {
    const err = checkKey(c, label, value, p.held)
    if (err) return setKeyErr(err)
    setKeyErr('')
    run(() => p.onSave({ ...c, keys: [...c.keys, { id: crypto.randomUUID(), label: label.trim(), key: value.trim(), addedAt: Date.now() }] }).then(() => { setLabel(''); setValue('') }), setKeyErr)
  }
  const saveUrl = () => { setUrlErr(''); run(async () => { await p.onSave({ ...c, url: url.trim() }); if (url.trim() !== '') await p.onFetch() }, setUrlErr) }
  const fetchNow = () => { setUrlErr(''); run(p.onFetch, setUrlErr) }
  const relabel = (a: Address, l: string) => {
    if (l.trim() === '' || l.trim() === heldLabel(c, a)) return
    save({ ...c, heldLabels: { ...c.heldLabels, [a.toLowerCase()]: l.trim() } }, setKeyErr)
  }
  const copy = async () => {
    const mine = myKeys(c, p.held)
    try {
      await navigator.clipboard.writeText(keyListJson(mine))
      p.onNotice({ text: `Copied ${keysLabel(mine.length)} to the clipboard.`, kind: 'ok' })
    } catch (e) {
      p.onNotice({ text: `Couldn’t copy your keys: ${text(e)}`, kind: 'warn' })
    }
  }

  return (
    <div style={page}>
      <div style={head}>
        <span aria-hidden="true" style={avatar(c.color, c.kind !== 'device', 56)}>{initials(c.name)}</span>
        <label style={{ ...S.label, flex: '1 1 220px' }}>{self ? 'You (your own keys)' : c.kind === 'device' ? 'Device' : 'Person'}
          <input type="text" value={name} disabled={self} onChange={(e) => { setName(e.target.value); setNameErr('') }} style={nameInput} />
        </label>
        {!self && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={saveName} disabled={nameUnchanged || busy} style={S.secondary(!nameUnchanged && !busy)}>Save name</button>
            <DeleteButton name={c.name} onDelete={p.onDelete} />
          </div>
        )}
      </div>
      <span style={{ fontSize: 14, color: C.muted }}>{summary}</span>
      {alert(nameErr)}

      <section style={card(12)}>
        {h3('Groups')}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {groups.map((g) => (
            <span key={g.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 4px 4px 12px', borderRadius: R.pill, background: '#EEF4FF', color: '#3538CD', fontSize: 13, fontWeight: 600 }}>{g.name}
              <button type="button" onClick={() => run(() => p.onSaveGroup({ ...g, members: g.members.filter((m) => m !== c.id) }), setNameErr)} disabled={busy} aria-label={`Remove from ${g.name}`}
                style={{ width: 26, height: 26, border: 0, borderRadius: R.pill, background: 'transparent', display: 'grid', placeItems: 'center', cursor: 'pointer' }}>{x(12, '#3538CD', 2.5)}</button>
            </span>
          ))}
          {groups.length === 0 && <span style={{ fontSize: 13, color: C.muted }}>Not in any groups</span>}
        </div>
        {joinable.length > 0 && (
          <label style={S.label}>Add to group
            <select value="" disabled={busy} onChange={(e) => { const g = joinable.find((j) => j.id === e.target.value); if (g) run(() => p.onSaveGroup({ ...g, members: [...g.members, c.id] }), setNameErr) }} style={select}>
              <option value="">Choose a group…</option>
              {joinable.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
        )}
      </section>

      <section style={card(16)}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, flex: 1 }}>Public keys</h3>
          <div role="radiogroup" aria-label="Where keys come from" style={{ display: 'flex', padding: 3, gap: 2, background: C.disabledBg, borderRadius: R.md }}>
            {(['manual', 'url'] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={c.source === s ? 'true' : 'false'} disabled={busy}
                onClick={() => { if (c.source !== s) save({ ...c, source: s }, setKeyErr) }} style={seg(c.source === s)}>{s === 'manual' ? 'Listed here' : 'From a URL'}</button>
            ))}
          </div>
        </div>
        {isUrl && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ ...S.label, flex: '1 1 280px' }}>Keys URL
                <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }} />
              </label>
              <button type="button" onClick={saveUrl} disabled={url.trim() === c.url || busy} style={S.secondary(url.trim() !== c.url && !busy)}>Save URL</button>
              <button type="button" onClick={fetchNow} disabled={c.url === '' || busy} className="hov" style={S.secondary(c.url !== '' && !busy)}>Refresh</button>
            </div>
            <div style={fetchTone(status.warn)}>{status.text}</div>
            {alert(urlErr)}
          </div>
        )}
        <div style={list}>
          {held.map((a, i) => (
            <div key={a} style={divided(i)}>
              {keyIcon}
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                <input type="text" aria-label={`Label for ${short(a)}`} defaultValue={heldLabel(c, a)} onBlur={(e) => relabel(a, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                  style={{ ...S.input, minHeight: 32, padding: '0 8px', fontWeight: 600, maxWidth: 260 }} />
                <span title={a} style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{short(a)}</span>
              </span>
              <span style={{ padding: '1px 8px', borderRadius: 6, background: '#ECFDF3', color: '#067647', fontSize: 12, fontWeight: 600 }}>held</span>
            </div>
          ))}
          {keys.map((k, i) => (
            <div key={k.id} style={divided(held.length + i)}>
              {keyIcon}
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{k.label}</span>
                <span title={k.key} style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{short(k.key)}</span>
              </span>
              <span style={{ fontSize: 12, color: C.muted }}>{isUrl ? 'From URL' : `Added ${ago(now, k.addedAt)}`}</span>
              {!isUrl && removeBtn(`Remove key ${k.label}`, () => save({ ...c, keys: c.keys.filter((e) => e.id !== k.id) }, setKeyErr), busy)}
            </div>
          ))}
          {count === 0 && <p style={{ margin: 0, padding: 16, fontSize: 14, color: C.warn }}>{isUrl ? 'No keys from the URL yet, so this contact can’t be given access.' : 'No keys yet, so this contact can’t be given access.'}</p>}
        </div>
        {!isUrl && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 14, border: `1px dashed ${C.field}`, borderRadius: R.lg }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ ...S.label, flex: '0 1 160px' }}>Label
                <input type="text" value={label} onChange={(e) => { setLabel(e.target.value); setKeyErr('') }} placeholder="e.g. Phone" style={S.input} />
              </label>
              <label style={{ ...S.label, flex: '1 1 240px' }}>Public key
                <input type="text" value={value} onChange={(e) => { setValue(e.target.value); setKeyErr('') }} placeholder="Paste a public key" style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }} />
              </label>
              <button type="button" onClick={addKey} disabled={busy} style={{ minHeight: 44, padding: '0 18px', border: 0, borderRadius: R.md, background: C.ink, color: '#FFFFFF', font: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Add key</button>
            </div>
          </div>
        )}
        {alert(keyErr)}
        {self && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={p.onGenerate} className="hov" style={S.secondary()}>Generate key</button>
            <button type="button" onClick={p.onImport} className="hov" style={S.secondary()}>Import key…</button>
            <button type="button" onClick={() => void copy()} className="hov" style={S.secondary()}>Copy my keys</button>
          </div>
        )}
      </section>

      {self && p.chainKeys}
      <AccessCard access={p.access} onOpenChain={p.onOpenChain} />
    </div>
  )
}
