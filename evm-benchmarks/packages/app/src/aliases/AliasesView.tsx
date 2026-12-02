// The Aliases app: every installed contract in display order, and a drawer to edit one's label, icon and order (plan 51).
import { useEffect, useState } from 'react'
import { KEPT, byPosition, type ContractView } from '@evmb/workspace'
import { labelOf, place } from '../apps/group'
import { kindOf, type AppViewProps } from '../apps/kinds'
import { MetaFields, lookOf, saveMeta } from '../apps/MetaDialog'
import { ContractIcon } from '../contracts/ContractIcon'
import { useRun } from '../identity/IdentityCard'
import { Drawer } from '../shell/Drawer'
import { NavLink } from '../shell/NavLink'
import { Table, moved } from '../keygroups/Table'
import { C, FONT, S } from '../theme'

/**
 * The table: Icon, Name (label, a link to its app), Alias, Kind (or Other), Address, Position (or —), rows in `byPosition` order,
 * each with a drag handle (an admin, on a chain with `metas()`). A row opens its drawer (`sel`: its alias); one no longer listed closes.
 */
export function AliasesView(p: AppViewProps) {
  const rows = byPosition(p.installed ?? [])
  const open = p.sel ? rows.find((c) => c.name === p.sel) : undefined
  useEffect(() => { if (p.sel && !open) p.onSel?.(undefined, true) }, [p.sel, open])
  const { busy, error, run } = useRun()
  return <>
    {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere' }}>{error}</p>}
    <AliasesTable {...p} rows={rows} openRow={open} run={busy ? () => {} : run} />
    {open && <AliasDrawer key={open.name} {...p} c={open} among={rows.map((c) => c.name)} />}
  </>
}

/** The table itself (hook-free): a drop writes the new order (`reorder`, one block) through `run`, then re-reads. */
export function AliasesTable(p: AppViewProps & { rows: ContractView[]; openRow?: ContractView; run(fn: () => Promise<void>): void }) {
  const { rows } = p
  const drop = (from: number, to: number) => {
    const names = moved(rows.map((c) => c.name), from, to)
    if (names) p.run(() => p.ws.reorder(p.chain.id, names).then(p.refresh))
  }
  return (
    <Table rows={rows} empty="No contracts." onSelect={(c) => p.onSel?.(c.name)} selected={(c) => c === p.openRow} onMove={p.admin === true && p.meta ? drop : undefined} columns={[
      { title: 'Icon', cell: (c) => <ContractIcon meta={c.meta} kind={kindOf(c, p.market)} size={28} /> },
      { title: 'Name', cell: (c) => <NavLink to={{ s: 'contracts', on: p.chain.id, ...place(rows, c.name, p.market) }}>{labelOf([c], c.name)}</NavLink> },
      { title: 'Alias', cell: (c) => c.name },
      { title: 'Kind', cell: (c) => kindOf(c, p.market)?.name ?? 'Other' },
      { title: 'Address', cell: (c) => <code style={{ fontFamily: FONT.mono, fontSize: 12 }}>{c.address}</code> },
      { title: 'Position', cell: (c) => c.meta.position ?? '—' },
    ]} />
  )
}

/** The drawer's Save, as MetaDialog's. */
export { saveMeta }

/**
 * `c`'s drawer: Label, Icon, Colour, Fill and Show in nav bar with Save, and Move up / Move down within the table (`among`, disabled at its ends), when the chain's
 * Aliases keeps metadata; Open (its app); Uninstall (not for kept names). Not an admin: each disabled with why (`denied`); while that read is pending, disabled with none.
 */
function AliasDrawer(p: AppViewProps & { among: string[] }) {
  const { ws, chain, c } = p
  const kind = kindOf(c, p.market)
  const name = labelOf([c], c.name)
  const [look, setLook] = useState(() => lookOf(c))
  const { busy, error, run } = useRun()
  // not an admin: why; the admin read still pending: disabled with no reason
  const why = p.admin === false ? p.denied ?? 'You don’t have Deploy permission.' : undefined
  const no = p.admin !== true
  const at = p.among.indexOf(c.name)
  const button = (text: string, off: boolean, onClick: () => void, color?: string) => (
    <button type="button" disabled={no || busy || off} title={why} onClick={onClick} className="hov"
      style={{ ...S.secondary(!no && !busy && !off), minHeight: 36, padding: '0 12px', fontSize: 13, ...(color && !no ? { color } : {}) }}>{text}</button>
  )
  const move = (dir: -1 | 1) => run(() => ws.move(chain.id, c.name, dir, p.among).then(p.refresh))
  const save = () => run(() => ws.setMeta(chain.id, c.name, saveMeta(look, kind)).then(p.refresh))
  const uninstall = () => {
    if (!confirm(`Uninstall ${name}? The contract stays on the chain; only its entry goes.`)) return
    run(() => ws.uninstall(chain.id, c.name).then(() => { p.onSel?.(undefined, true); p.refresh() }))
  }
  return (
    <Drawer title={name} onClose={() => p.onSel?.(undefined)}>
      {p.meta && <>
        <MetaFields alias={c.name} look={look} onLook={setLook} kind={kind?.type ?? 'Custom'} kindChoice />
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
          <input type="checkbox" checked={!!look.nav} onChange={(e) => setLook({ ...look, nav: e.target.checked })} style={{ width: 18, height: 18, margin: 0 }} />Show in nav bar
        </label>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {button('Save', false, save)}
          {button('Move up', at <= 0, () => move(-1))}
          {button('Move down', at === p.among.length - 1, () => move(1))}
        </div>
      </>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <NavLink to={{ s: 'contracts', on: chain.id, ...place(p.installed ?? [], c.name, p.market) }}>Open</NavLink>
        {p.admin !== undefined && !KEPT.includes(c.name) && button('Uninstall', false, uninstall, C.error)}
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere' }}>{error}</p>}
    </Drawer>
  )
}
