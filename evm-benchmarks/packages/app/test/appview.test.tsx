import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'react-dom/server'
import { zeroAddress } from 'viem'
import type { ChainRecord, ContractView, Workspace } from '@evmb/workspace'
import { ActivityPanel } from '../src/apps/ActivityPanel'
import { EventsPanel } from '../src/contracts/ContractDetail'
import { AppView, GovernedBy, moveAmong, studioDraft, urlPanel, writeRule } from '../src/apps/AppView'
import { GearMenu } from '../src/apps/GearMenu'
import { PermissionsPanel } from '../src/apps/PermissionsPanel'
import { MetaDialog } from '../src/apps/MetaDialog'
import { TYPES } from '../src/contracts/view'
import type { Kind } from '../src/apps/kinds'
import { Ctx, type AppState } from '../src/state'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'").replaceAll('&amp;', '&')
const noop = () => {}
const SHA = 'ab'.repeat(32)
const root: ChainRecord = { id: 'root', name: 'Root', desc: '', createdAt: 0, status: 'shared' }
const view = (name: string, recipe: string, n: number, access: string = zeroAddress): ContractView =>
  ({ name, address: `0x${String(n).padStart(40, '0')}`, recipe, params: '', access: access as ContractView['address'], meta: {} })
const kv = view('kv', '', 9)
const admins = view('admins', `builtin:key-group;sha256=${SHA}`, 2)
const state = { signins: 0, me: undefined, held: [], workerUrl: '', wallets: { list: () => [] } } as unknown as AppState
const ws = new Proxy({}, { get: () => () => new Promise(noop) }) as unknown as Workspace
const app = (o: Partial<Parameters<typeof AppView>[0]> = {}) => html(<Ctx.Provider value={state}>
  <AppView ws={ws} chain={root} c={kv} installed={[kv, admins]} market={{ url: '', entries: [] }} onBack={noop} onOpen={noop} onChanged={noop} onInstalled={noop} onStudio={noop} {...o} />
</Ctx.Provider>)
const items = (h: string) => [...h.matchAll(/role="menuitem"[^>]*>([^<]*)</g)].map((m) => m[1])

describe('studioDraft', () => {
  test('a built-in: its flattened source, from its recipe', async () => {
    const dir = join(import.meta.dir, '../../contracts/src')
    const sources = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.sol')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]))
    const c = view('keys', `builtin:key-entries;sha256=${SHA}`, 3)
    const d = await studioDraft(c, [], undefined, sources)
    expect(d?.source).toContain('contract KeyEntries')
    expect(d?.source).toContain('contract Guarded')
    expect(d?.from).toBe(c.recipe)
    expect(await studioDraft(kv, [], undefined, sources)).toBeUndefined()
    // the gear's item follows it: enabled for the built-in, disabled when there is no source
    const gear = (d: unknown) => html(<GearMenu open admin name="keys" studio={!!d} onToggle={noop} onChoose={noop} />)
    expect(gear(d)).not.toMatch(/disabled=""[^>]*>Open in Studio/)
    expect(gear(await studioDraft(c, [], undefined, {}))).toMatch(/disabled=""[^>]*>Open in Studio/)
  })
})

describe('the app view', () => {
  test('the header: Contracts / <name> and a gear that opens a menu', () => {
    const h = app()
    expect(h).toMatch(/>Contracts<\/button>\s*\/\s*<[^>]*>kv</)
    expect(h).toMatch(/<button[^>]*aria-haspopup="menu"/)
  })

  test('an instance of a collection: Contracts / Key groups / admins, the collection a link', () => {
    const h = app({ c: admins, collection: { title: 'Key groups', onOpen: noop } })
    expect(h).toMatch(/>Contracts<\/button>\s*\/\s*<button[^>]*>Key groups<\/button>\s*\/\s*<span>admins</)
  })

  test('a kind with a View renders it as the body; one without opens on Read & write', () => {
    const own: Kind = { id: 'x', name: 'X', type: 'Custom', desc: '', source: 'builtin', View: () => <p>own view</p> }
    expect(app({ kind: own })).toContain('own view')
    expect(app({ kind: own })).not.toContain('aria-label="Read & write"')
    expect(app()).toContain('aria-label="Read & write"')
  })

  test('the panel is the given one (from the URL): Contracts / <name> / <panel>, the name a link back to its view', () => {
    const own: Kind = { id: 'x', name: 'X', type: 'Custom', desc: '', source: 'builtin', View: () => <p>own view</p> }
    const h = app({ kind: own, panel: 'Events' })
    expect(h).toContain('aria-label="Events"')
    expect(h).not.toContain('own view')
    expect(h).toMatch(/<button[^>]*>kv<\/button>\s*\/\s*Events/)
  })

  test('the gear menu lists its items in order, with a separator before Uninstall', () => {
    const h = html(<GearMenu open admin name="kv" studio onToggle={noop} onChoose={noop} />)
    expect(items(h)).toEqual(['Permissions', 'Read & write', 'Events', 'ABI', 'Block explorer', 'APIs', 'Open in Studio', 'Uninstall'])
    expect(h).toMatch(/Open in Studio<\/button><[^>]*role="separator"/)
  })

  test('Open in Studio is disabled when the source can\'t be resolved', () => {
    expect(html(<GearMenu open admin name="kv" studio={false} onToggle={noop} onChoose={noop} />)).toMatch(/disabled=""[^>]*>Open in Studio/)
    expect(html(<GearMenu open admin name="kv" studio onToggle={noop} onChoose={noop} />)).not.toMatch(/disabled=""[^>]*>Open in Studio/)
  })

  test('Uninstall: a non-admin sees it disabled with the chain\'s reason; none while the answer is read', () => {
    expect(items(html(<GearMenu open name="kv" studio onToggle={noop} onChoose={noop} />))).not.toContain('Uninstall')
    const h = html(<GearMenu open admin={false} denied="Only members of admins can add here." name="kv" studio onToggle={noop} onChoose={noop} />)
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*title="Only members of admins can add here."[^>]*>Uninstall<|<button[^>]*title="Only members of admins can add here."[^>]*disabled=""[^>]*>Uninstall</)
  })

  test('kept names don\'t offer Uninstall', () => {
    for (const name of ['aliases', 'keys', 'me', 'admins', 'policy', 'profile', 'sessions']) {
      expect(items(html(<GearMenu open admin name={name} studio onToggle={noop} onChoose={noop} />))).not.toContain('Uninstall')
    }
  })
})

describe('Block explorer', () => {
  test('each row: event name, short tx hash, block; newest first as given', () => {
    const tx = `0x${'12'.repeat(32)}` as const
    const h = html(<ActivityPanel events={[{ name: 'Set', args: {}, block: 7, tx }, { name: 'Writer', args: {}, block: 3, tx }]} />)
    expect(h).toContain('>Set<')
    expect(h).toContain('0x1212…1212')
    expect(h).toContain('Block 7')
    expect(h.indexOf('>Set<')).toBeLessThan(h.indexOf('>Writer<'))
    expect(html(<ActivityPanel events={[]} />)).toContain('No activity yet')
  })
  test('Events and Block explorer say why when the ABI can\'t be resolved', () => {
    for (const P of [EventsPanel, ActivityPanel]) {
      expect(html(<P resolved={{ none: true }} />)).toContain('has no recipe')
      expect(html(<P resolved={{ missing: true }} />)).toContain('source isn’t available')
    }
  })
})

describe('Permissions', () => {
  test('the Aliases entry\'s access, and for a policy-guarded contract the governing group\'s name', () => {
    const h = html(<PermissionsPanel c={kv} installed={[kv, admins]} rule={admins.address} />)
    expect(h).toContain('managed by the chain’s access list')
    expect(h).toContain('>admins<')
    const own = html(<PermissionsPanel c={view('kv', '', 9, admins.address)} installed={[kv, admins]} rule={null} />)
    expect(own).toContain('>admins<')
    expect(own).toContain('Not guarded by the chain’s policy')
  })
  test('a zero rule reads as no rule yet', () => {
    expect(html(<PermissionsPanel c={kv} installed={[kv]} rule={zeroAddress} />)).toContain('has no rule for it yet')
  })
})

describe('writeRule', () => {
  const policy = view('policy', `builtin:policy;sha256=${SHA}`, 5)
  const stub = (on: (fn: string) => unknown) => ({ read: async (_: string, _a: string, _abi: unknown, fn: string) => on(fn) }) as unknown as Workspace
  test('the rule\'s group when guarded by the chain\'s policy; null when not', async () => {
    expect(await writeRule(stub((fn) => (fn === 'policy' ? policy.address : admins.address)), 'root', kv, policy)).toBe(admins.address)
    expect(await writeRule(stub(() => admins.address), 'root', kv, policy)).toBeNull()
    expect(await writeRule(stub(() => { throw new Error('x') }), 'root', kv)).toBeNull()
  })
  test('no policy(): not guarded; any other read error throws', async () => {
    expect(await writeRule(stub(() => { throw new Error('execution reverted') }), 'root', kv, policy)).toBeNull()
    await expect(writeRule(stub(() => { throw new Error('network down') }), 'root', kv, policy)).rejects.toThrow('network down')
  })
})

describe('urlPanel', () => {
  test('the default panel is not written to the URL', () => {
    expect(urlPanel('Read & write', false)).toBeUndefined()
    expect(urlPanel(undefined, true)).toBeUndefined()
    expect(urlPanel('Read & write', true)).toBe('Read & write')
    expect(urlPanel('Events', false)).toBe('Events')
  })
})

describe('Governed by', () => {
  const g = (gov?: { keySet: ContractView['address']; alias?: string } | null) => html(<GovernedBy gov={gov} onOpen={noop} />)
  test('ws.governedBy: a listed key set by its alias, a link to its app; another by its short address; none: nothing', () => {
    expect(g({ keySet: admins.address, alias: 'admins' })).toMatch(/Governed by <button[^>]*>admins<\/button>/)
    expect(g({ keySet: kv.address })).toMatch(/Governed by <span[^>]*>0x0000…0009</)
    for (const r of [null, undefined]) expect(g(r)).toBe('')
  })
})

describe('display metadata (plan 42)', () => {
  const at = (c: ContractView, meta: ContractView['meta']): ContractView => ({ ...c, meta })
  const tok = view('tok', `builtin:token;sha256=${SHA}`, 5)
  test('the title and breadcrumb show the label; the icon is the chosen one', () => {
    const c = at(kv, { label: 'Ledger', icon: 'Token' })
    const h = app({ c, installed: [c, admins] })
    expect(h).toMatch(/<h2[^>]*>Ledger</); expect(h).toMatch(/>Contracts<\/button>\s*\/\s*<span>Ledger</)
    expect(h).toContain(TYPES.Token.icon); expect(h).not.toContain(TYPES.Custom.icon)
  })
  test('the gear offers Rename, icon & position first, only when the chain\'s Aliases keeps metadata', () => {
    const gear = (o: Partial<Parameters<typeof GearMenu>[0]>) => items(html(<GearMenu open admin name="kv" studio onToggle={noop} onChoose={noop} {...o} />))
    expect(gear({ meta: true })[0]).toBe('Rename, icon & position')
    expect(gear({ meta: false })).not.toContain('Rename, icon & position')
    expect(gear({})).not.toContain('Rename, icon & position')
    // not an admin: there, disabled with why
    expect(html(<GearMenu open admin={false} denied="No." meta name="kv" studio onToggle={noop} onChoose={noop} />)).toMatch(/disabled="" title="No."[^>]*>Rename, icon & position/)
  })
  test('the dialog: Label (the current label, the alias as placeholder) and an Icon picker of every type, the current one checked', () => {
    const h = html(<MetaDialog c={at(kv, { label: 'Ledger', icon: 'Token' })} onSave={async () => {}} onClose={noop} />)
    expect(h).toContain('Rename, icon & position')
    expect(h).toMatch(/<label[^>]*>Label<input[^>]*value="Ledger"/); expect(h).toContain('placeholder="kv"')
    expect(h).toContain('aria-label="Icon"')
    for (const t of Object.keys(TYPES)) expect(h).toContain(`aria-label="${t}"`)
    expect(h).toMatch(/aria-checked="true"[^>]*aria-label="Token"/)
    // plan 52: the same fields as the Aliases drawer
    for (const l of ['aria-label="Search icons"', 'aria-label="Colour"', 'aria-label="Fill"', '>Solid<']) expect(h).toContain(l)
    // none chosen: the kind's
    expect(html(<MetaDialog c={kv} onSave={async () => {}} onClose={noop} />)).toMatch(/aria-checked="true"[^>]*aria-label="Custom"/)
  })
  test('Move up / Move down move within what the user sees: a collection\'s rows, else the grid\'s apps; disabled at the ends', () => {
    const b = (name: string, id: string, n: number) => view(name, `builtin:${id};sha256=${SHA}`, n)
    const keys = b('keys', 'key-entries', 1), g1 = b('g1', 'key-group', 2), policy = b('policy', 'policy', 3), g2 = b('g2', 'key-group', 4)
    const list = [keys, g1, policy, g2, kv]
    // a single between the two groups is skipped; the grid moves by each app's first contract
    expect(moveAmong(list, 'g2')).toEqual(['g1', 'g2'])
    expect(moveAmong(list, 'policy')).toEqual(['keys', 'g1', 'policy', 'kv'])
    const arrows = (c: ContractView, o: Partial<Parameters<typeof AppView>[0]> = {}) => app({ c, installed: list, canAdd: true, meta: true, ...o })
    const disabled = (h: string, a: string) => new RegExp(`aria-label="${a}"[^>]*disabled`).test(h)
    expect(disabled(arrows(g2), 'Move up')).toBe(false); expect(disabled(arrows(g2), 'Move down')).toBe(true)
    expect(disabled(arrows(g1), 'Move up')).toBe(true); expect(disabled(arrows(g1), 'Move down')).toBe(false)
    expect(disabled(arrows(keys), 'Move up')).toBe(true); expect(disabled(arrows(policy), 'Move up')).toBe(false)
    // the ends follow position, not Aliases order
    const first = at(g2, { position: 0 })
    expect(disabled(arrows(first, { installed: [keys, g1, policy, first, kv] }), 'Move up')).toBe(true)
    expect(arrows(keys, { canAdd: false })).not.toContain('Move up')
    expect(arrows(keys, { canAdd: undefined })).not.toContain('Move up')
    expect(arrows(keys, { meta: false })).not.toContain('Move up')
  })
  test('Governed by names the group by its label; the link opens its alias', () => {
    const h = html(<GovernedBy gov={{ keySet: admins.address, alias: 'admins' }} installed={[at(admins, { label: 'Admins team' })]} onOpen={noop} />)
    expect(h).toMatch(/Governed by <button[^>]*>Admins team<\/button>/)
  })
})
