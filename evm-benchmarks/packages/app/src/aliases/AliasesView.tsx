// The Aliases app: every installed contract in display order, and a drawer to edit one's label, icon and order (plan 51).
import { useEffect, useState } from 'react'
import { KEPT, byPosition, type Meta } from '@evmb/workspace'
import { iconOf, labelOf, place } from '../apps/group'
import { kindOf, type AppViewProps, type Kind } from '../apps/kinds'
import { MetaFields } from '../apps/MetaDialog'
import { TYPES, tile, type ContractType } from '../contracts/view'
import { useRun } from '../identity/IdentityCard'
import { Drawer } from '../shell/Drawer'
import { NavLink } from '../shell/NavLink'
import { Table } from '../keygroups/Table'
import { C, FONT, S } from '../theme'

const glyph = (t: ContractType) => <span aria-hidden="true" style={tile(t, 28, 8)}>
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[t].icon} /></svg>
</span>

/**
 * The table: Icon, Name (label), Alias, Kind (or Other), Address, Position (or —), rows in `byPosition` order. A row opens its
 * drawer (`sel`: its alias); one no longer listed closes.
 */
export function AliasesView(p: AppViewProps) {
  const rows = byPosition(p.installed ?? [])
  const open = p.sel ? rows.find((c) => c.name === p.sel) : undefined
  useEffect(() => { if (p.sel && !open) p.onSel?.(undefined, true) }, [p.sel, open])
  return <>
    <Table rows={rows} empty="No contracts." onSelect={(c) => p.onSel?.(c.name)} selected={(c) => c === open} columns={[
      { title: 'Icon', cell: (c) => glyph(iconOf(c, kindOf(c, p.market))) },
      { title: 'Name', cell: (c) => labelOf([c], c.name) },
      { title: 'Alias', cell: (c) => c.name },
      { title: 'Kind', cell: (c) => kindOf(c, p.market)?.name ?? 'Other' },
      { title: 'Address', cell: (c) => <code style={{ fontFamily: FONT.mono, fontSize: 12 }}>{c.address}</code> },
      { title: 'Position', cell: (c) => c.meta.position ?? '—' },
    ]} />
    {open && <AliasDrawer key={open.name} {...p} c={open} among={rows.map((c) => c.name)} />}
  </>
}

/** The drawer's Save: a blank label clears it; the kind's own icon (its type, Custom without a kind) stores none, as MetaDialog. */
export const saveMeta = (label: string, icon: ContractType | undefined, kind?: Kind): Pick<Meta, 'label' | 'icon'> =>
  ({ label: label.trim() || undefined, icon: icon === (kind?.type ?? 'Custom') ? undefined : icon })

/**
 * `c`'s drawer: Label and Icon with Save, and Move up / Move down within the table (`among`, disabled at its ends), when the chain's
 * Aliases keeps metadata; Open (its app); Uninstall (not for kept names). Not an admin: each disabled with why (`denied`); while that read is pending, disabled with none.
 */
function AliasDrawer(p: AppViewProps & { among: string[] }) {
  const { ws, chain, c } = p
  const kind = kindOf(c, p.market)
  const name = labelOf([c], c.name)
  const [label, setLabel] = useState(c.meta.label ?? '')
  const [icon, setIcon] = useState<ContractType | undefined>(c.meta.icon && Object.hasOwn(TYPES, c.meta.icon) ? c.meta.icon as ContractType : undefined)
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
  const save = () => run(() => ws.setMeta(chain.id, c.name, saveMeta(label, icon, kind)).then(p.refresh))
  const uninstall = () => {
    if (!confirm(`Uninstall ${name}? The contract stays on the chain; only its entry goes.`)) return
    run(() => ws.uninstall(chain.id, c.name).then(() => { p.onSel?.(undefined, true); p.refresh() }))
  }
  return (
    <Drawer title={name} onClose={() => p.onSel?.(undefined)}>
      {p.meta && <>
        <MetaFields alias={c.name} label={label} onLabel={setLabel} icon={icon} onIcon={setIcon} kindIcon={kind?.type ?? 'Custom'} />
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
