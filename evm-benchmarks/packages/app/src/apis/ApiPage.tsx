import { useContext, useEffect, useState } from 'react'
import { isAddress, type AbiFunction, type Address } from 'viem'
import { nameFor, parseMapping, resolve, type ApiView, type ChainRecord, type Contact, type ContractView, type Group, type Mapping, type Ref, type Workspace } from '@evmb/workspace'
import { card } from '../contracts/view'
import { Ctx, cancelled, readError, text } from '../state'
import { AbiForm } from '../studio/AbiForm'
import { C, FONT, R, S, short } from '../theme'
import { canEdit, requestPath, routeUrl } from './view'

type Role = 'editor' | 'caller'
type People = { contacts?: Contact[]; groups?: Group[]; held?: Address[] }
export const h3 = (t: string) => <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t}</h3>
export const alert = (t: string) => <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{t}</p>
const small = { ...S.secondary(true), minHeight: 36, padding: '0 12px', fontSize: 13 }
const row = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderTop: '1px solid #EAECF0' } as const
const chip = { padding: '2px 7px', borderRadius: 6, background: '#F2F4F7', color: '#344054', fontSize: 11, fontWeight: 600 } as const
const parsed = (t: string): { m: Mapping } | { error: string } => { try { return { m: parseMapping(t) } } catch (e) { return { error: (e as Error).message } } }

/** A Try it answer: its status and JSON body, as text. */
export function TryResult(p: { status: number; body: unknown }) {
  return (
    <pre style={{ margin: 0, padding: 12, borderRadius: R.md, background: '#F9FAFB', border: '1px solid #EAECF0', fontFamily: FONT.mono, fontSize: 13, color: p.status === 200 ? C.ink : C.error, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
      {`${p.status}\n${JSON.stringify(p.body, null, 2)}`}
    </pre>
  )
}

/** One route: `GET …/api/<api>/<path>`, inputs for its function, the full URL with Copy (`local`: labelled Works after you deploy.), and Try it. */
function Route(p: { local?: boolean; api: string; chainId: string; origin: string; path: string; fn: AbiFunction; onTry(path: string): Promise<{ status: number; body: unknown }> }) {
  const [values, setValues] = useState<string[]>([])
  const [out, setOut] = useState<{ status: number; body: unknown } | { error: string }>()
  const [busy, setBusy] = useState(false)
  const req = requestPath(p.path, p.fn.inputs, values)
  const url = routeUrl(p.origin, p.chainId, p.api, req)
  const run = () => {
    setBusy(true)
    setOut(undefined)
    p.onTry(req).then(setOut, (e) => setOut(cancelled(e) ? undefined : { error: text(e) })).finally(() => setBusy(false))
  }
  return (
    <li style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 16, borderTop: `1px solid ${C.divider}` }}>
      <h4 style={{ margin: 0, fontFamily: FONT.mono, fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>GET …/api/{p.api}/{p.path}</h4>
      <AbiForm inputs={p.fn.inputs} values={values} disabled={busy} onChange={(v) => { setValues(v); setOut(undefined) }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px', borderRadius: R.md, background: '#F9FAFB', border: '1px solid #EAECF0' }}>
        <span style={{ flex: '1 1 260px', minWidth: 0, fontFamily: FONT.mono, fontSize: 13, color: C.text, userSelect: 'all', overflowWrap: 'anywhere' }}>{url}</span>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(url).catch(() => {})} className="hov" style={small}>Copy</button>
      </div>
      {/* the worker serves a chain only once it's deployed */}
      {p.local && <span style={{ fontSize: 13, color: C.muted }}>Works after you deploy.</span>}
      <div><button type="button" onClick={run} disabled={busy} aria-busy={busy} style={S.secondary(!busy)}>Try it</button></div>
      {out && ('error' in out ? alert(out.error) : <TryResult status={out.status} body={out.body} />)}
    </li>
  )
}

/** Who can edit or Who can call: rows (named from contacts) and, for the admin, Remove and an Add row (an address, contact or group). */
function RoleList(p: People & {
  title: string; hint: string; rows: { address: Address; badge: string; fixed?: boolean }[]; admin: boolean
  onChange(who: Address[], on: boolean): Promise<void>
}) {
  const [address, setAddress] = useState('')
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const send = (who: () => Address[], on: boolean, done = () => {}) => {
    setBusy(true)
    setError('')
    Promise.resolve().then(() => p.onChange(who(), on)).then(done, (e) => { if (!cancelled(e)) setError(text(e)) }).finally(() => setBusy(false))
  }
  const added = (): Address[] => {
    if (!pick) {
      if (!isAddress(address.trim())) throw new Error('That isn’t an address.')
      return [address.trim() as Address]
    }
    const [kind, ...id] = pick.split(':')
    const r = resolve({ kind: kind as Ref['kind'], id: id.join(':') }, p.contacts ?? [], p.groups ?? [], p.held ?? [])
    if (!r.addresses.length) throw new Error(r.problems[0] ?? 'No keys yet, so this contact can’t be added.')
    return r.addresses
  }
  const canAdd = !busy && (pick !== '' || address.trim() !== '')
  return (
    <section aria-label={p.title} style={card}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {h3(p.title)}
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: C.muted }}>{p.hint}</p>
      </div>
      {p.rows.length > 0 && <div style={{ border: '1px solid #EAECF0', borderRadius: 12, overflow: 'hidden' }}>
        {p.rows.map((m, i) => {
          const name = p.contacts && nameFor(m.address, p.contacts, p.held ?? [])
          return (
            <div key={m.address} style={i === 0 ? { ...row, borderTop: 0 } : row}>
              {name
                ? <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}><span style={{ fontSize: 14, fontWeight: 600 }}>{name}</span><span title={m.address} style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{short(m.address)}</span></span>
                : <span title={m.address} style={{ fontFamily: FONT.mono, fontSize: 14, fontWeight: 600 }}>{short(m.address)}</span>}
              <span style={chip}>{m.badge}</span>
              <span style={{ flex: 1 }} />
              {p.admin && !m.fixed && <button type="button" onClick={() => send(() => [m.address], false)} disabled={busy} aria-label={`Remove ${name ?? short(m.address)}`} className="hov" style={small}>Remove</button>}
            </div>
          )
        })}
      </div>}
      {p.admin && <form onSubmit={(e) => { e.preventDefault(); if (canAdd) send(added, true, () => { setAddress(''); setPick('') }) }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ ...S.label, flex: '1 1 320px' }}>Address
          <input type="text" value={address} onChange={(e) => { setAddress(e.target.value); setPick(''); setError('') }} placeholder="0x…" spellCheck={false} style={{ ...S.input, fontFamily: FONT.mono }} />
        </label>
        {p.contacts && <label style={{ ...S.label, flex: '1 1 200px' }}>Contact or group
          <select value={pick} onChange={(e) => { setPick(e.target.value); setAddress(''); setError('') }} style={S.input}>
            <option value="">Choose a contact or group…</option>
            {p.contacts.map((c) => <option key={c.id} value={`contact:${c.id}`}>{c.name}</option>)}
            {p.groups?.map((g) => <option key={g.id} value={`group:${g.id}`}>{g.name}</option>)}
          </select>
        </label>}
        <button type="submit" disabled={!canAdd} style={S.primary(canAdd)}>Add</button>
      </form>}
      {error && alert(error)}
    </section>
  )
}

/** Edit routes: the mapping's JSON, validated as typed; Save routes sends it. */
function EditRoutes(p: { routes: string; onSave(t: string): Promise<void>; onDone(): void }) {
  const [t, setT] = useState(p.routes)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const check = parsed(t)
  const ok = !busy && 'm' in check
  const save = () => {
    setBusy(true)
    setError('')
    p.onSave(t).then(p.onDone, (e) => { if (!cancelled(e)) setError(text(e)) }).finally(() => setBusy(false))
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <textarea aria-label="Routes" value={t} disabled={busy} spellCheck={false} rows={14} onChange={(e) => { setT(e.target.value); setError('') }}
        style={{ ...S.input, padding: 12, fontFamily: FONT.mono, fontSize: 13, resize: 'vertical' }} />
      {'error' in check && alert(check.error)}
      {error && alert(error)}
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" onClick={save} disabled={!ok} aria-busy={busy} style={S.primary(ok)}>Save routes</button>
        <button type="button" onClick={p.onDone} disabled={busy} style={S.secondary(!busy)}>Cancel</button>
      </div>
    </div>
  )
}

/**
 * API `name` on chain `chainId` from its `view`: Routes (each with Try it and Copy; Edit routes for editors), then
 * Who can edit and Who can call (changed by the admin). `onTry` gets the request path with its query.
 */
export function ApiDetail(p: People & {
  name: string; chainId: string; origin: string; local?: boolean; me?: string; view?: ApiView; error?: string
  onTry(path: string): Promise<{ status: number; body: unknown }>; onSaveRoutes(routes: string): Promise<void>; onRole(who: Address[], role: Role, on: boolean): Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const v = p.view
  if (!v) return p.error ? alert(p.error) : null
  const m = parsed(v.routes)
  const admin = !!p.me && v.admin.toLowerCase() === p.me.toLowerCase()
  const people = { contacts: p.contacts, groups: p.groups, held: p.held }
  return (
    <>
      <section aria-label="Routes" style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ flex: 1 }}>{h3('Routes')}</span>
          {canEdit(v, p.me) && !editing && <button type="button" onClick={() => setEditing(true)} style={small}>Edit routes</button>}
        </div>
        {editing
          ? <EditRoutes routes={v.routes} onSave={p.onSaveRoutes} onDone={() => setEditing(false)} />
          : 'error' in m ? alert(m.error)
          : <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
              {m.m.routes.map((r) => {
                const fn = m.m.functions.find((f) => f.name === r.fn && r.path.split('/').every((s) => !s.startsWith(':') || f.inputs.some((i) => i.name === s.slice(1))))!
                return <Route key={r.path} local={p.local} api={p.name} chainId={p.chainId} origin={p.origin} path={r.path} fn={fn} onTry={p.onTry} />
              })}
            </ul>}
      </section>
      <RoleList {...people} title="Who can edit" hint="Editors can change the routes, and call them." admin={admin}
        rows={[{ address: v.admin, badge: 'Admin', fixed: true }, ...v.editors.map((address) => ({ address, badge: 'Editor' }))]}
        onChange={(who, on) => p.onRole(who, 'editor', on)} />
      <RoleList {...people} title="Who can call" hint="Callers can use the routes; chain access isn’t needed." admin={admin}
        rows={v.callers.map((address) => ({ address, badge: 'Caller' }))} onChange={(who, on) => p.onRole(who, 'caller', on)} />
    </>
  )
}

/** ApiDetail for the HTTP API `contract` on `chain`: reads it, and again after each change. */
export function ApiPage(p: People & { ws: Workspace; chain: ChainRecord; contract: ContractView; origin: string; me?: string }) {
  const { ws, chain, contract: k } = p
  const [got, setGot] = useState<{ view?: ApiView; error?: string }>({})
  const load = () => ws.api(chain.id, k.name).then((view) => setGot({ view }), (e) => setGot(cancelled(e) ? {} : { error: readError(e, chain.name) }))
  // again after a Sign in, which re-reads what stopped
  const signins = useContext(Ctx)?.signins
  useEffect(() => { void load() }, [ws, chain.id, k.name, signins])
  return (
    <ApiDetail name={k.name} chainId={chain.id} origin={p.origin} local={chain.status === 'local'} me={p.me} view={got.view} error={got.error} contacts={p.contacts} groups={p.groups} held={p.held}
      onTry={(path) => { const q = path.indexOf('?'); return q < 0 ? ws.callApi(chain.id, k.name, path) : ws.callApi(chain.id, k.name, path.slice(0, q), path.slice(q + 1)) }}
      onSaveRoutes={async (routes) => { await ws.setApiRoutes(chain.id, k.name, routes); await load() }}
      onRole={async (who, role, on) => { for (const a of who) await ws.setApiRole(chain.id, k.name, a, role, on); await load() }} />
  )
}
