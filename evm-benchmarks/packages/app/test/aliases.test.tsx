import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ChainRecord, ContractView, Workspace } from '@evmb/workspace'
import { AliasesView, saveMeta } from '../src/aliases/AliasesView'
import { AppsPage } from '../src/apps/AppsPage'
import { AppView } from '../src/apps/AppView'
import { available, kindOf, kinds } from '../src/apps/kinds'
import { TYPES } from '../src/contracts/view'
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
    expect(rows.map((r) => r.slice(1))).toEqual([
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
    expect(saveMeta(' Ledger ', 'Registry', kindOf(keys))).toEqual({ label: 'Ledger', icon: undefined })
    expect(saveMeta('', 'Token', kindOf(keys))).toEqual({ label: undefined, icon: 'Token' })
    expect(saveMeta('', 'Custom', undefined)).toEqual({ label: undefined, icon: undefined })
    expect(saveMeta('', undefined, kindOf(keys))).toEqual({ label: undefined, icon: undefined })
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
  test('Permissions: the self-entry, managed by the chain’s ChainAccess, says the chain’s access list', () => {
    const ca = '0x00000000000000000000000000000000000000c0' as ContractView['address']
    const self = { ...aliases, access: ca }
    expect(html(<PermissionsPanel c={self} installed={[self, keys]} rule={null} />)).toContain('managed by the chain’s access list')
    // another entry with that access, too
    expect(html(<PermissionsPanel c={{ ...tok, access: ca }} installed={[self, tok]} rule={null} />)).toContain('managed by the chain’s access list')
  })
})
