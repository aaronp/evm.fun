import { useState } from 'react'
import type { Address } from 'viem'
import { checkGroupName, resolve, type Contact, type Group } from '@evmb/workspace'
import { C, S } from '../theme'
import { plural } from '../chains/view'
import { avatar } from './ContactsList'
import { AccessCard, DeleteButton, alert, card, divided, h3, head, list, nameInput, page, removeBtn, select, type Access } from './ContactDetail'
import { initials, keysLabel } from './view'

/** The prototype's group pane (groupVm). Each change saves the whole group; `onSave`/`onDelete` reject with the message to show. */
export function GroupDetail(p: {
  group: Group; contacts: Contact[]; groups: Group[]; held: Address[]; access?: Access[]
  onSave(g: Group): Promise<void>; onDelete(): Promise<void>; onOpenChain(id: string): void
}) {
  const g = p.group
  const [name, setName] = useState(g.name)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = (next: Group) => { setBusy(true); p.onSave(next).catch((e) => setError(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false)) }
  const r = resolve({ kind: 'group', id: g.id }, p.contacts, p.groups, p.held)
  const members = g.members.map((id) => p.contacts.find((c) => c.id === id)).filter((c) => c !== undefined)
  const addable = p.contacts.filter((c) => !g.members.includes(c.id))
  const unchanged = name.trim() === g.name
  const saveName = () => {
    const err = checkGroupName(p.groups, name, g.id)
    if (err) return setError(err)
    setError('')
    save({ ...g, name: name.trim() })
  }
  const detail = (c: Contact) => keysLabel(resolve({ kind: 'contact', id: c.id }, p.contacts, p.groups, p.held).addresses.length) + (c.source === 'url' ? ' · from URL' : '')

  return (
    <div style={page}>
      <div style={head}>
        <span aria-hidden="true" style={avatar(g.color, false, 56)}>{initials(g.name)}</span>
        <label style={{ ...S.label, flex: '1 1 220px' }}>{`Group · ${plural(members.length, 'member', 'members')} · ${keysLabel(r.addresses.length)}`}
          <input type="text" value={name} onChange={(e) => { setName(e.target.value); setError('') }} style={nameInput} />
        </label>
        <button type="button" onClick={saveName} disabled={unchanged || busy} style={S.secondary(!unchanged && !busy)}>Save name</button>
        <DeleteButton name={g.name} onDelete={p.onDelete} />
      </div>
      {alert(error)}
      <section style={card(12)}>
        {h3('Members')}
        <div style={list}>
          {members.map((c, i) => (
            <div key={c.id} style={divided(i)}>
              <span aria-hidden="true" style={avatar(c.color, c.kind !== 'device', 36)}>{initials(c.name)}</span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{c.name}</span><span style={{ fontSize: 12, color: C.muted }}>{detail(c)}</span>
              </span>
              {removeBtn(`Remove ${c.name} from ${g.name}`, () => save({ ...g, members: g.members.filter((m) => m !== c.id) }), busy)}
            </div>
          ))}
          {members.length === 0 && <p style={{ margin: 0, padding: 16, fontSize: 14, color: C.muted }}>No members yet.</p>}
        </div>
        {addable.length > 0 && (
          <label style={S.label}>Add member
            <select value="" disabled={busy} onChange={(e) => { if (e.target.value) save({ ...g, members: [...g.members, e.target.value] }) }} style={select}>
              <option value="">Choose a contact…</option>
              {addable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Giving this group access gives it to every member's keys.</p>
      </section>
      <AccessCard access={p.access} onOpenChain={p.onOpenChain} />
    </div>
  )
}
