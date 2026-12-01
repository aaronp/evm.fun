// An opened app: icon and label, its own view below, and the gear (⚙) for the rest.
import { useContext, useEffect, useState, type ReactNode } from 'react'
import { keccak256, toHex, type Abi, type Address, type Hex } from 'viem'
import { compileInWorker } from '@evmb/solc'
import { KeyEntries, Policy } from '@evmb/contracts'
import { absent, defaultMapping, mappingText, parseRecipe, type ChainRecord, type ContractView, type Draft, type EventView, type Workspace } from '@evmb/workspace'
import { ApisCard } from '../apis/ApisCard'
import { apiName, apisFor, ownRoutes } from '../apis/view'
import { AbiPanel, EventsPanel, ReadWritePanel } from '../contracts/ContractDetail'
import { TYPES, tile } from '../contracts/view'
import { Ctx, cancelled, readError, text } from '../state'
import type { NewDraft } from '../studio/CreateTab'
import { builtinSources } from '../studio/builtinSources'
import { flatten } from '../studio/flatten'
import { loadIndex, loadSource } from '../studio/market'
import { resolveAbi, type Resolved } from '../studio/resolve'
import { C, FONT, R, link, short } from '../theme'
import { ActivityPanel } from './ActivityPanel'
import { GearMenu, type GearItem, type Panel } from './GearMenu'
import { groupApps, iconOf, labelOf } from './group'
import { kindOf, kinds, type Kind, type Market } from './kinds'
import { MetaDialog } from './MetaDialog'
import { PermissionsPanel } from './PermissionsPanel'

/** Policy's WRITE action: `bytes4(keccak256("mychain.write"))`. */
const WRITE = keccak256(toHex('mychain.write')).slice(0, 10) as Hex
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * For `c` on chain `id`, the key group its WRITE rule in the chain's `policy` resolves to (zero: no rule yet); null when not
 * guarded: no policy installed, `c` has no `policy()`, or another one. Other read errors throw.
 */
// the default panel (an own view's body, else Read & write) is the URL without `panel`
export const urlPanel = (x: Panel | undefined, own: boolean): Panel | undefined => (x === (own ? undefined : 'Read & write') ? undefined : x)

export async function writeRule(ws: Workspace, id: string, c: ContractView, policy?: ContractView): Promise<Address | null> {
  if (!policy) return null
  const at = await ws.read(id, c.address, KeyEntries.abi as Abi, 'policy', []).catch((e) => { if (absent(e)) return undefined; throw e })
  return typeof at === 'string' && same(at, policy.address) ? await ws.read(id, policy.address, Policy.abi as Abi, 'ruleOf', [c.address, WRITE]) as Address : null
}

/**
 * `Governed by <label>` for `ws.governedBy`'s answer (a link opening that alias's app; the label from `installed`), else
 * `Governed by <short address>`; nothing when it's null (not guarded, or no rule) or not read yet.
 */
export function GovernedBy(p: { gov?: { keySet: Address; alias?: string } | null; installed?: ContractView[]; onOpen(alias: string): void }) {
  const g = p.gov
  if (!g) return null
  return <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Governed by {g.alias
    ? <button type="button" onClick={() => p.onOpen(g.alias!)} style={link}>{labelOf(p.installed ?? [], g.alias)}</button>
    : <span title={g.keySet} style={{ fontFamily: FONT.mono }}>{short(g.keySet)}</span>}</p>
}

/**
 * What `name` moves among, as the user sees it (display order): its collection's rows when it's an instance, else the grid's
 * apps, each by its first contract.
 */
export function moveAmong(installed: ContractView[], name: string, market?: Market): string[] {
  const apps = groupApps(installed, market)
  const mine = apps.find((e) => 'collection' in e && e.collection.some((x) => x.name === name))
  return mine && 'collection' in mine ? mine.collection.map((x) => x.name) : apps.map((e) => ('single' in e ? e.single.name : e.collection[0]!.name))
}

/** `c`'s source as a new draft (`from` its recipe): a built-in's flattened Solidity, a marketplace entry's or this browser's draft; else undefined. */
export async function studioDraft(c: ContractView, drafts: Draft[], f?: typeof fetch, sources = builtinSources): Promise<NewDraft | undefined> {
  const r = parseRecipe(c.recipe)
  const file = r?.kind === 'builtin' ? kindOf(c)?.file : undefined
  const source = file ? (() => { try { return flatten(file, sources) } catch { return undefined } })() : r?.kind === 'draft' ? drafts.find((d) => d.id === r.id)?.source
    : r?.kind === 'market' ? await loadIndex(r.index, f).then((es) => { const e = es.find((x) => x.id === r.id); return e && loadSource(r.index, e, f) }).catch(() => undefined)
    : undefined
  return source === undefined ? undefined : { name: c.name, source, from: c.recipe }
}

/**
 * App `c` on `chain`: `Contracts / <label>` (an instance: `Contracts / <collection> / <label>`, the collection a link), its icon and label,
 * Move up and Move down (among what the user sees, `moveAmong`; when `canAdd` and the chain's Aliases keeps metadata, `meta`), the gear; below, its own view (`body`, else its kind's
 * View, else Read & write) or the panel chosen from the gear. `installed`: the chain's contracts (names, APIs, the policy);
 * `onChanged` re-reads them; `onInstalled` after Add API; `onUninstalled` after Uninstall (back to its collection, or the grid); `onStudio` opens a fork in the editor.
 * `panel`: the gear's panel shown (none: its own view, else Read & write), chosen with `onPanel` (App keeps it in the URL); `sel`/`onSel`: its view's selected row (also in the URL).
 */
export function AppView(p: {
  ws: Workspace; chain: ChainRecord; c: ContractView; kind?: Kind; meta?: boolean; collection?: { title: string; onOpen(): void }; installed: ContractView[]; market: Market; canAdd?: boolean; denied?: string; body?: ReactNode; panel?: Panel; sel?: string
  onBack(): void; onOpen(alias: string, sel?: string): void; onChanged(): void; rereadAccess?(): Promise<void>; onInstalled(name: string): void; onUninstalled(name: string): void; onStudio(d: NewDraft): void; onPanel?(p?: Panel): void; onSel?(sel?: string, replace?: boolean): void
}) {
  const { ws, chain, c } = p
  const signins = useContext(Ctx)?.signins
  const View = p.kind?.View
  const own = p.body ?? (View && <View ws={ws} chain={chain} c={c} installed={p.installed} open={p.onOpen} refresh={p.onChanged} rereadAccess={p.rereadAccess} sel={p.sel} onSel={p.onSel}
    admin={p.canAdd} denied={p.denied} meta={p.meta} market={p.market} />)
  const panel = p.panel ?? (own ? undefined : 'Read & write')
  const setPanel = (x?: Panel) => p.onPanel?.(urlPanel(x, !!own))
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState('')
  // the ABI, my routes (a draft's or market entry's) and the source to fork, read once
  const [got, setGot] = useState<{ resolved?: Resolved; routes?: string; studio?: NewDraft }>({})
  useEffect(() => {
    let live = true
    const set = (o: typeof got) => { if (live) setGot((x) => ({ ...x, ...o })) }
    const fail = (e: unknown) => { if (live && !cancelled(e)) setError(text(e)) }
    ws.drafts().then((drafts) => {
      ownRoutes(c, { drafts, marketUrl: p.market.url }).then((routes) => set({ routes })).catch(fail)
      studioDraft(c, drafts).then((studio) => set({ studio })).catch(fail)
      return resolveAbi(c, { drafts, compile: compileInWorker, marketUrl: p.market.url })
    }).then((resolved) => set({ resolved }), (e) => set({ resolved: { error: text(e) } }))
    return () => { live = false }
  }, [])
  const abi = got.resolved && 'abi' in got.resolved ? got.resolved.abi : undefined
  // events (Events, Block explorer): read when shown, again after a write and on Sign in
  const [ev, setEv] = useState<{ list?: EventView[]; error?: string }>({})
  const loadEvents = (a: Abi) => ws.events(chain.id, c.address, a).then((list) => setEv({ list }), (e) => setEv(cancelled(e) ? {} : { error: readError(e, chain.name) }))
  const wantsEvents = panel === 'Events' || panel === 'Block explorer'
  useEffect(() => { if (abi && wantsEvents) void loadEvents(abi) }, [abi, wantsEvents, signins])
  // Governed by: the chain's answer (a read error shows nothing; Permissions says why)
  const [gov, setGov] = useState<{ keySet: Address; alias?: string } | null>()
  useEffect(() => {
    let live = true
    ws.governedBy(chain.id, c.address).then((g) => { if (live) setGov(g) }, () => {})
    return () => { live = false }
  }, [signins])
  // Permissions: for a contract guarded by the chain's policy, the key group its WRITE rule resolves to (null: not guarded; zero: no rule yet)
  const [perm, setPerm] = useState<{ rule?: Address | null; error?: string }>({})
  useEffect(() => {
    if (panel !== 'Permissions') return
    let live = true
    writeRule(ws, chain.id, c, p.installed.find((x) => kindOf(x)?.id === 'policy'))
      .then((rule) => { if (live) setPerm({ rule }) }, (e) => { if (live) setPerm(cancelled(e) ? {} : { error: readError(e, chain.name) }) })
    return () => { live = false }
  }, [panel, signins])

  const choose = (i: GearItem) => {
    setError('')
    if (i === 'Open in Studio') { if (got.studio) p.onStudio(got.studio) }
    else if (i === 'Rename, icon & position') setEditing(true)
    else if (i === 'Uninstall') {
      if (!confirm(`Uninstall ${name}? The contract stays on the chain; only its entry goes.`)) return
      ws.uninstall(chain.id, c.name).then(() => p.onUninstalled(c.name), (e) => { if (!cancelled(e)) setError(text(e)) })
    } else setPanel(i)
  }
  // Add API: the http-api kind's install, over this contract
  const addApi = async (a: { name: string; routes: string }) => {
    const k = kinds().find((x) => x.id === 'http-api')!
    await k.install!(ws, chain, { name: a.name, values: { routes_: a.routes }, target: c, abi: async () => got.resolved ?? { none: true } })
    p.onInstalled(a.name)
  }
  const type = iconOf(c, p.kind)
  const name = labelOf([c], c.name)
  // Move up / Move down: my place among what the user sees (`moveAmong`); each disabled at its end and while a move is sent
  const among = moveAmong(p.installed, c.name, p.market), at = among.indexOf(c.name)
  const move = (dir: -1 | 1) => { setError(''); setMoving(true); ws.move(chain.id, c.name, dir, among).then(p.onChanged, (e) => { if (!cancelled(e)) setError(text(e)) }).finally(() => setMoving(false)) }
  const arrow = (dir: -1 | 1, label: string, d: string, off: boolean) => (
    <button type="button" aria-label={label} title={label} disabled={off || moving} onClick={() => move(dir)} className="hov"
      style={{ width: 28, height: 28, border: `1px solid ${C.field}`, borderRadius: R.md, display: 'grid', placeItems: 'center', background: '#FFFFFF', color: off ? C.faint : C.text, cursor: off ? 'default' : 'pointer' }}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </button>
  )
  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '20px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: C.muted }}>
        <button type="button" onClick={p.onBack} style={link}>Contracts</button> / {p.collection && <><button type="button" onClick={p.collection.onOpen} style={link}>{p.collection.title}</button> / </>}{panel && own
          ? <><button type="button" onClick={() => setPanel(undefined)} style={link}>{name}</button> / {panel}</>
          : <span>{name}</span>}
      </nav>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <span aria-hidden="true" style={tile(type, 40, 10)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[type].icon} /></svg>
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, overflowWrap: 'anywhere' }}>{name}</h2>
            <GovernedBy gov={gov} installed={p.installed} onOpen={p.onOpen} />
          </div>
          {p.canAdd && p.meta && at >= 0 && <div style={{ display: 'flex', gap: 4, flex: 'none' }}>
            {arrow(-1, 'Move up', 'M12 19V5M5 12l7-7 7 7', at === 0)}
            {arrow(1, 'Move down', 'M12 5v14M19 12l-7 7-7-7', at === among.length - 1)}
          </div>}
        </div>
        <GearMenu open={menu} name={c.name} admin={p.canAdd} meta={p.meta} denied={p.denied} studio={!!got.studio} onToggle={() => setMenu((o) => !o)} onChoose={choose} />
      </div>
      {editing && <MetaDialog c={c} kind={p.kind} onClose={() => setEditing(false)} onSave={(m) => ws.setMeta(chain.id, c.name, m).then(p.onChanged)} />}
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere' }}>{error}</p>}
      {!panel ? own : (
        <div role="region" aria-label={panel} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {panel === 'Permissions' && <PermissionsPanel c={c} installed={p.installed} rule={perm.rule} error={perm.error} />}
          {panel === 'Read & write' && <ReadWritePanel resolved={got.resolved}
            onRead={(fn, args) => ws.read(chain.id, c.address, abi!, fn, args)}
            onWrite={async (fn, args) => { await ws.write(chain.id, c.address, abi!, fn, args) }} />}
          {panel === 'Events' && <EventsPanel events={ev.list} error={ev.error} resolved={got.resolved} />}
          {panel === 'ABI' && <AbiPanel contract={c} market={p.market} resolved={got.resolved} />}
          {panel === 'Block explorer' && <ActivityPanel events={ev.list} error={ev.error} resolved={got.resolved} />}
          {panel === 'APIs' && <ApisCard apis={apisFor(c.address, p.installed)} canAdd={p.canAdd} denied={p.denied} name={apiName(c.name, p.installed.map((x) => x.name))}
            routes={got.routes ?? (abi ? mappingText(defaultMapping(abi)) : '')} onOpen={p.onOpen} onAdd={addApi} />}
        </div>
      )}
    </div>
  )
}
