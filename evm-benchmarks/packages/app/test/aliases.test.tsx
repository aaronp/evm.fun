import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ChainRecord, ContractView, Workspace } from '@evmb/workspace'
import { AliasesTable, AliasesView, saveMeta } from '../src/aliases/AliasesView'
import { lookOf } from '../src/apps/MetaDialog'
import { groupApps } from '../src/apps/group'
import { moved } from '../src/keygroups/Table'
import { AppsPage } from '../src/apps/AppsPage'
import { AppView } from '../src/apps/AppView'
import { available, kindOf, kinds } from '../src/apps/kinds'
import { TYPES } from '../src/contracts/view'
import { COLOURS, ContractIcon, loadLucide, searchIcons } from '../src/contracts/ContractIcon'
import { Ctx, type AppState } from '../src/state'
import { PermissionsPanel } from '../src/apps/PermissionsPanel'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'").replaceAll('&amp;', '&')
const noop = () => {}
const SHA = 'ab'.repeat(32)
const root: ChainRecord = { id: 'root', name: 'Root', desc: '', createdAt: 0, status: 'shared' }
const view = (name: string, recipe: string, n: number, meta: ContractView['meta'] = {}): ContractView =>
  ({ name, address: `0x${String(n).padStart(40, '0')}`, recipe, params: '', access: '0x0000000000000000000000000000000000000002', meta })
const b = (name: string, id: string, n: number, meta?: ContractView['meta']) => view(name, `builtin:${id};sha256=${SHA}`, n, meta)
const aliases = b('aliases', 'aliases', 1)
const keys = b('keys', 'key-entries', 2)
const tok = b('tok', 'token', 3, { label: 'Ledger', icon: 'Escrow' })
const bench = view('bench', '', 4, { position: 0 })
// display order: bench (position 0), then the rest in Aliases order
const list = [aliases, keys, tok, bench]
const ws = new Proxy({}, { get: () => () => new Promise(noop) }) as unknown as Workspace
const state = { signins: 0, me: undefined, held: [], workerUrl: '', wallets: { list: () => [] } } as unknown as AppState
const table = (o: Partial<Parameters<typeof AliasesView>[0]> = {}) => html(
  <AliasesView ws={ws} chain={root} c={aliases} installed={list} open={noop} refresh={noop} admin meta onSel={noop} {...o} />)
const drawer = (h: string) => h.slice(h.indexOf('role="dialog"'))
const disabled = (h: string, label: string) => new RegExp(`<button[^>]*disabled=""[^>]*>${label}<`).test(h)
const titled = (h: string, label: string) => h.match(new RegExp(`<button[^>]*title="([^"]*)"[^>]*>${label}<`))?.[1]

describe('the Aliases kind', () => {
  test('a single at alias aliases, a Registry with its own view', () => {
    const k = kinds().find((x) => x.id === 'aliases')!
    expect(k).toMatchObject({ id: 'aliases', name: 'Aliases', type: 'Registry', single: true, alias: 'aliases', source: 'builtin' })
    expect(k.View).toBe(AliasesView)
    expect(kindOf(aliases)).toBe(k)
  })
  test('never offered in Available: it can\'t be installed', () => {
    expect(available(root, []).map((k) => k.id)).not.toContain('aliases')
    expect(available(root, list).map((k) => k.id)).not.toContain('aliases')
  })
})

describe('the Aliases table', () => {
  test('columns Icon, Name, Alias, Kind, Address, Position; rows in display order', () => {
    const h = table()
    expect([...h.matchAll(/<th scope="col"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Icon', 'Name', 'Alias', 'Kind', 'Address', 'Position'])
    const rows = [...h.matchAll(/<tr [^>]*aria-selected[^>]*>(.*?)<\/tr>/g)].map((m) => [...m[1]!.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((c) => c[1]!.replace(/<[^>]+>/g, '')))
    expect(rows.map((r) => r.slice(2))).toEqual([
      ['bench', 'bench', 'Other', bench.address, '0'],
      ['aliases', 'aliases', 'Aliases', aliases.address, '—'],
      ['keys', 'keys', 'Key entries', keys.address, '—'],
      ['Ledger', 'tok', 'Token', tok.address, '—'],
    ])
  })
  test('Review Focus 3: a label and icon show in the table and on the grid card', () => {
    // the same list feeds both: after a Save, App re-reads it (refresh)
    const edited = [aliases, { ...keys, meta: { label: 'Signing keys', icon: 'Escrow' } }]
    const row = table({ installed: edited }).match(/<tr [^>]*aria-selected[^>]*>(?:(?!<\/tr>).)*Signing keys.*?<\/tr>/)![0]
    expect(row).toContain(TYPES.Escrow.icon); expect(row).not.toContain(TYPES.Registry.icon)
    const grid = html(<AppsPage chain={root} installed={edited} market={{ url: '', entries: [] }} canInstall onOpen={noop} onInstall={noop} onCreate={noop} onMarket={noop} />)
    expect(grid).toContain('>Signing keys<'); expect(grid).not.toContain('>keys<')
  })
  test('the app opens on the table (its kind\'s View)', () => {
    const h = html(<Ctx.Provider value={state}><AppView ws={ws} chain={root} c={aliases} kind={kindOf(aliases)} installed={list} market={{ url: '', entries: [] }} canAdd meta
      onBack={noop} onOpen={noop} onChanged={noop} onInstalled={noop} onUninstalled={noop} onStudio={noop} /></Ctx.Provider>)
    expect(h).toContain('<th scope="col"')
    expect(h).toContain('>Position<')
  })
})

describe('drag to reorder, Name links (plan 52)', () => {
  const handles = (h: string) => (h.match(/aria-label="Drag to reorder"/g) ?? []).length
  test('a handle per row for an admin; none for a non-admin, while the admin read is pending, or without metas()', () => {
    expect(handles(table())).toBe(4)
    expect(handles(table({ admin: false }))).toBe(0)
    expect(handles(table({ admin: undefined }))).toBe(0)
    expect(handles(table({ meta: false }))).toBe(0)
  })
  test('moved: the dragged row lands at the drop row; on itself or out of range, nothing', () => {
    const xs = ['a', 'b', 'c', 'd']
    expect(moved(xs, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moved(xs, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moved(xs, 1, 1)).toBeUndefined()
    expect(moved(xs, -1, 1)).toBeUndefined(); expect(moved(xs, 0, 4)).toBeUndefined()
    expect(xs).toEqual(['a', 'b', 'c', 'd'])
  })
  test('Review Focus 3: a drop calls reorder with the new order, then refresh; a drop on itself changes nothing', async () => {
    const calls: unknown[] = []
    const w = { reorder: async (id: string, names: string[]) => { calls.push(['reorder', id, names]) } } as unknown as Workspace
    const runs: Promise<void>[] = []
    const t = AliasesTable({ ws: w, chain: root, c: aliases, installed: list, open: noop, refresh: () => { calls.push('refresh') }, admin: true, meta: true,
      rows: [bench, aliases, keys, tok], run: (f) => { runs.push(f()) } } as Parameters<typeof AliasesTable>[0])
    const onMove = (t as { props: { onMove?(a: number, b: number): void } }).props.onMove!
    onMove(1, 1)
    expect(runs).toHaveLength(0)
    onMove(0, 2)
    await Promise.all(runs)
    expect(calls).toEqual([['reorder', 'root', ['aliases', 'keys', 'bench', 'tok']], 'refresh'])
  })
  test('Review Focus 3: the new positions reorder the grid too (one list feeds both)', () => {
    const names = moved([bench, aliases, keys, tok].map((c) => c.name), 3, 0)!
    const after = list.map((c) => ({ ...c, meta: { ...c.meta, position: names.indexOf(c.name) } }))
    expect(groupApps(after).map((e) => ('single' in e ? e.single.name : e.collection[0]!.name))).toEqual(names)
    const h = table({ installed: after })
    expect([...h.matchAll(/<tr [^>]*aria-selected[^>]*>.*?<\/tr>/g)].map((m) => m[0].match(/<code[^>]*>([^<]*)</)![1])).toEqual(names.map((n) => list.find((c) => c.name === n)!.address))
  })
  test('the Name cell links to the contract\'s app; the row still opens the drawer', () => {
    const h = table()
    expect(h).toMatch(/<a href="\?s=contracts&on=root&app=token&item=tok"[^>]*>Ledger<\/a>/)
    expect(h).toMatch(/<a href="\?s=contracts&on=root&app=keys"[^>]*>keys<\/a>/)
    expect(h).toContain('class="row-select"')
  })
})

describe('the Aliases drawer', () => {
  test('a row opens on sel (its alias): title the label, Label (max 40), Icon with Kind’s icon, Save, arrows, Open, Uninstall', () => {
    const h = drawer(table({ sel: 'tok' }))
    expect(h).toMatch(/aria-label="Ledger"/)
    expect(h).toMatch(/<label[^>]*>Label<input[^>]*maxLength="40"[^>]*value="Ledger"/)
    expect(h).toContain('placeholder="tok"')
    expect(h).toContain('aria-label="Kind’s icon"')
    for (const t of Object.keys(TYPES)) expect(h).toContain(`aria-label="${t}"`)
    expect(h).toMatch(/aria-checked="true"[^>]*aria-label="Escrow"/)
    for (const l of ['Save', 'Move up', 'Move down', 'Uninstall']) expect(h).toContain(`>${l}<`)
    expect(h).toMatch(/<a href="\?s=contracts&on=root&app=token&item=tok"[^>]*>Open</)
  })
  test('no icon chosen: Kind’s icon is checked', () => {
    expect(drawer(table({ sel: 'keys' }))).toMatch(/aria-checked="true"[^>]*aria-label="Kind’s icon"/)
  })
  test('Review Focus 4: the arrows follow the table order and are disabled at its ends', () => {
    const first = drawer(table({ sel: 'bench' })), mid = drawer(table({ sel: 'keys' })), last = drawer(table({ sel: 'tok' }))
    expect(disabled(first, 'Move up')).toBe(true); expect(disabled(first, 'Move down')).toBe(false)
    expect(disabled(mid, 'Move up')).toBe(false); expect(disabled(mid, 'Move down')).toBe(false)
    expect(disabled(last, 'Move up')).toBe(false); expect(disabled(last, 'Move down')).toBe(true)
  })
  test('a single opens its own app; Uninstall hidden for kept names', () => {
    const h = drawer(table({ sel: 'keys' }))
    expect(h).toMatch(/<a href="\?s=contracts&on=root&app=keys"[^>]*>Open</)
    expect(h).not.toContain('>Uninstall<')
    expect(drawer(table({ sel: 'aliases' }))).not.toContain('>Uninstall<')
  })
  test('Review Focus 4: not an admin, Save, the arrows and Uninstall are disabled with the chain\'s reason', () => {
    const h = drawer(table({ sel: 'keys', admin: false, denied: 'Only admins.' }))
    for (const l of ['Save', 'Move up', 'Move down']) { expect(disabled(h, l)).toBe(true); expect(titled(h, l)).toBe('Only admins.') }
    const u = drawer(table({ sel: 'tok', admin: false }))
    expect(disabled(u, 'Uninstall')).toBe(true); expect(titled(u, 'Uninstall')).toBe('You don’t have Deploy permission.')
  })
  test('Save stores no icon when the kind’s own is picked, as the gear dialog does (Kind’s icon shows selected after)', () => {
    const none = { color: undefined, style: undefined }
    expect(saveMeta({ label: ' Ledger ', icon: 'Registry' }, kindOf(keys))).toEqual({ label: 'Ledger', icon: undefined, ...none })
    expect(saveMeta({ label: '', icon: 'Token' }, kindOf(keys))).toEqual({ label: undefined, icon: 'Token', ...none })
    expect(saveMeta({ label: '', icon: 'Custom' }, undefined)).toEqual({ label: undefined, icon: undefined, ...none })
    expect(saveMeta({ label: '', icon: undefined }, kindOf(keys))).toEqual({ label: undefined, icon: undefined, ...none })
  })
  test('while the admin read is pending, the actions are disabled with no reason', () => {
    const h = drawer(table({ sel: 'tok', admin: undefined }))
    for (const l of ['Save', 'Move up', 'Move down']) { expect(disabled(h, l)).toBe(true); expect(titled(h, l)).toBeUndefined() }
  })
  test('an Aliases without metas(): no Label, Icon, Save or arrows', () => {
    const h = drawer(table({ sel: 'tok', meta: false }))
    for (const l of ['>Label<', 'aria-label="Icon"', '>Save<', '>Move up<', '>Move down<']) expect(h).not.toContain(l)
    expect(h).toContain('>Open<')
  })
  test('Show in nav bar: a toggle, checked when pinned; Save stores nav: true, unchecked none; none without metas()', () => {
    expect(drawer(table({ sel: 'tok' }))).toMatch(/<input type="checkbox"(?![^>]*checked)[^>]*>Show in nav bar</)
    const pinned = [aliases, keys, { ...tok, meta: { ...tok.meta, nav: true } }, bench]
    expect(drawer(table({ installed: pinned, sel: 'tok' }))).toMatch(/<input type="checkbox"[^>]*checked=""[^>]*>Show in nav bar</)
    expect(saveMeta({ label: '', nav: true }, kindOf(keys)).nav).toBe(true)
    expect(saveMeta({ label: '', nav: false }, kindOf(keys)).nav).toBeUndefined()
    expect(drawer(table({ sel: 'tok', meta: false }))).not.toContain('Show in nav bar')
  })
  test('Save keeps a stored colour, style or icon it doesn\'t know (validated only when shown)', () => {
    const odd = { ...tok, meta: { label: 'Ledger', icon: 'lucide:gone', color: 'mauve', style: 'weird' as 'solid', nav: true } }
    expect(saveMeta({ ...lookOf(odd), label: 'Book' }, kindOf(tok))).toEqual({ label: 'Book', icon: 'lucide:gone', color: 'mauve', style: 'weird' as 'solid', nav: true })
  })
  test('Permissions: the self-entry, managed by the chain’s ChainAccess, says the chain’s access list', () => {
    const ca = '0x00000000000000000000000000000000000000c0' as ContractView['address']
    const self = { ...aliases, access: ca }
    expect(html(<PermissionsPanel c={self} installed={[self, keys]} rule={null} />)).toContain('managed by the chain’s access list')
    // another entry with that access, too
    expect(html(<PermissionsPanel c={{ ...tok, access: ca }} installed={[self, tok]} rule={null} />)).toContain('managed by the chain’s access list')
  })
})

describe('ContractIcon (plan 52)', () => {
  const icon = (meta: ContractView['meta'], k = kindOf(keys), size = 28) => html(<ContractIcon meta={meta} kind={k} size={size} />)
  test('a type icon; none, unknown or not own: the kind\'s; no kind: Custom', () => {
    expect(icon({ icon: 'Escrow' })).toContain(TYPES.Escrow.icon)
    for (const i of [undefined, 'nope', 'toString']) expect(icon({ icon: i })).toContain(TYPES.Registry.icon)
    expect(html(<ContractIcon meta={{}} size={28} />)).toContain(TYPES.Custom.icon)
  })
  test('a Lucide icon before its set loads: a placeholder the same size, no glyph', () => {
    const h = icon({ icon: 'lucide:anchor' }, kindOf(keys), 36)
    expect(h).toContain('width:36px;height:36px'); expect(h).not.toContain('<svg')
  })
  test('a failed Lucide load: the kind\'s icon, Couldn\'t load icons. in the picker, and the next load retries', async () => {
    let failed = false
    await loadLucide(() => Promise.reject(new Error('chunk'))).catch(() => { failed = true })
    expect(failed).toBe(true)
    expect(icon({ icon: 'lucide:anchor' })).toContain(TYPES.Registry.icon)
    expect(drawer(table({ sel: 'tok' }))).toContain("Couldn't load icons.")
    expect((await loadLucide()).has('anchor')).toBe(true)
    expect(drawer(table({ sel: 'tok' }))).not.toContain("Couldn't load icons.")
  })
  test('a Lucide icon after load: its shapes, as elements', async () => {
    const { icons } = await import('lucide')
    await loadLucide()
    const h = icon({ icon: 'lucide:anchor' })
    for (const [tag, a] of icons.Anchor) { expect(h).toContain(`<${tag}`); for (const v of Object.values(a)) expect(h).toContain(`"${v}"`) }
    expect(h).not.toContain(TYPES.Registry.icon)
  })
  test('Review Focus 2: an unknown or removed Lucide name shows the kind\'s icon, never a blank', async () => {
    await loadLucide()
    for (const i of ['lucide:not-an-icon', 'lucide:', 'lucide:to-string']) expect(icon({ icon: i })).toContain(TYPES.Registry.icon)
  })
  test('each style: tinted (default, and unknown), solid, outline', () => {
    const { tint, ink } = TYPES.Registry
    for (const s of [undefined, 'tinted', 'weird']) expect(icon({ style: s as 'tinted' })).toContain(`background:${tint};color:${ink}`)
    expect(icon({ style: 'solid' })).toContain(`background:${ink};color:#FFFFFF`)
    const o = icon({ style: 'outline' })
    expect(o).toContain('background:transparent'); expect(o).toContain(`border:1.5px solid ${ink}`); expect(o).toContain(`color:${ink}`)
  })
  test('each colour, from the app\'s tints and inks; unknown: the kind\'s', () => {
    expect(Object.keys(COLOURS)).toEqual(['indigo', 'blue', 'green', 'amber', 'red', 'pink', 'teal', 'grey'])
    for (const [c, { tint, ink }] of Object.entries(COLOURS)) {
      expect(icon({ color: c })).toContain(`background:${tint};color:${ink}`)
      expect(icon({ color: c, style: 'solid' })).toContain(`background:${ink}`)
    }
    expect(new Set(Object.values(COLOURS).map((x) => x.tint)).size).toBe(8)
    expect(icon({ color: 'mauve' })).toContain(`background:${TYPES.Registry.tint}`)
  })
  test('the picker filters by name (kebab), each icon once', async () => {
    await loadLucide()
    const r = searchIcons('anch')
    expect(r).toContain('anchor'); expect(r.every((n) => n.includes('anch'))).toBe(true)
    expect(searchIcons('ANCHOR')).toContain('anchor')
    expect(searchIcons('zzzz-none')).toEqual([]); expect(searchIcons(' ')).toEqual([])
    // an alias and its icon share one glyph: listed once
    const alarm = searchIcons('alarm', Infinity)
    expect(alarm.filter((n) => n === 'alarm-check' || n === 'alarm-clock-check')).toHaveLength(1)
    expect(searchIcons('a').length).toBe(48)
  })
  test('Save stores lucide:<name>, color and style; tinted (the default) stores none', () => {
    expect(saveMeta({ label: '', icon: 'lucide:anchor', color: 'teal', style: 'solid' }, kindOf(keys)))
      .toEqual({ label: undefined, icon: 'lucide:anchor', color: 'teal', style: 'solid' })
    expect(saveMeta({ label: '', icon: 'lucide:anchor', color: undefined, style: 'tinted' }, kindOf(keys)).style).toBeUndefined()
  })
  test('the drawer: Icon with Search icons and the current Lucide icon checked, Colour (Kind’s colour + 8), Fill (Tinted, Solid, Outline)', async () => {
    await loadLucide()
    const lu = { ...tok, meta: { icon: 'lucide:anchor', color: 'teal', style: 'outline' as const } }
    const h = drawer(table({ installed: [aliases, keys, lu, bench], sel: 'tok' }))
    expect(h).toMatch(/<input[^>]*aria-label="Search icons"/)
    expect(h).toMatch(/aria-checked="true"[^>]*aria-label="anchor"/)
    expect(h).toMatch(/role="radiogroup" aria-label="Colour"/)
    expect(h).toContain('aria-label="Kind’s colour"')
    for (const c of ['Indigo', 'Blue', 'Green', 'Amber', 'Red', 'Pink', 'Teal', 'Grey']) expect(h).toContain(`aria-label="${c}"`)
    expect(h).toMatch(/aria-checked="true"[^>]*aria-label="Teal"/)
    expect(h).toMatch(/role="radiogroup" aria-label="Fill"/)
    for (const f of ['Tinted', 'Solid', 'Outline']) expect(h).toContain(`>${f}<`)
    expect(h).toMatch(/aria-checked="true"[^>]*>Outline</)
    // none stored: Kind’s colour and Tinted
    const k = drawer(table({ sel: 'keys' }))
    expect(k).toMatch(/aria-checked="true"[^>]*aria-label="Kind’s colour"/); expect(k).toMatch(/aria-checked="true"[^>]*>Tinted</)
  })
  test('the table and the grid card show a Lucide icon in its colour', async () => {
    await loadLucide()
    const lu = { ...keys, meta: { icon: 'lucide:anchor', color: 'teal' } }
    const row = table({ installed: [aliases, lu] }).match(/<tr [^>]*aria-selected[^>]*>(?:(?!<\/tr>).)*>keys<.*?<\/tr>/)![0]
    expect(row).toContain(`background:${COLOURS.teal.tint}`); expect(row).not.toContain(TYPES.Registry.icon)
    const grid = html(<AppsPage chain={root} installed={[aliases, lu]} market={{ url: '', entries: [] }} canInstall onOpen={noop} onInstall={noop} onCreate={noop} onMarket={noop} />)
    expect(grid).toContain(`background:${COLOURS.teal.tint}`)
  })
})
