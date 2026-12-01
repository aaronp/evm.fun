import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { Table } from '../src/keygroups/Table'
import { Drawer } from '../src/shell/Drawer'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '')
const noop = () => {}
const t = (o: Partial<Parameters<typeof Table<string>>[0]> = {}) => html(
  <Table columns={[{ title: 'Name', cell: (r: string) => r }]} rows={['a', 'b']} empty="none" {...o} />)

describe('Table', () => {
  test('add: a round labelled button; disabled with the reason; none otherwise', () => {
    expect(t({ add: { label: 'New key group', onClick: noop } })).toMatch(/<button[^>]*aria-label="New key group"/)
    const d = t({ add: { label: 'New key group', onClick: noop, disabled: 'Sign in to add' } })
    expect(d).toContain('title="Sign in to add"')
    expect(d).toMatch(/<button[^>]*disabled/)
    expect(t()).not.toContain('<button')
  })
  test('action: disabled with the reason (New key group for a non-admin)', () => {
    const d = t({ action: { label: 'New key group', onClick: noop, disabled: 'Only members of admins can add here.' } })
    expect(d).toMatch(/<button[^>]*title="Only members of admins can add here."[^>]*disabled=""[^>]*>New key group</)
    expect(t({ action: { label: 'New key group', onClick: noop } })).not.toMatch(/disabled/)
  })
  test('rowAction: a last cell per row, hidden until hover; none without it', () => {
    const h = t({ rowAction: (r) => <button type="button">Del {r}</button> })
    expect(h.match(/class="row-action"/g)).toHaveLength(2)
    expect(h).toContain('Del a')
    expect(t()).not.toContain('row-action')
    expect(t().match(/<td/g)).toHaveLength(2)
    expect(h.match(/<td/g)).toHaveLength(4)
  })
  test('onSelect: rows are focusable with aria-selected', () => {
    const h = t({ onSelect: noop, selected: (r) => r === 'b' })
    expect(h).toContain('class="row-select"')
    expect(h).toContain('background:#EEF2FF')
    expect(h.match(/background:#EEF2FF/g)).toHaveLength(1) // only the selected row
    expect(h).toContain('aria-selected="true"')
    expect(h).toContain('aria-selected="false"')
    expect(h).toContain('tabindex="0"')
    expect(t()).not.toContain('aria-selected')
  })
})

describe('Table drag to reorder (plan 52)', () => {
  type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } }
  /** every host element in `el`'s tree, Table expanded (it's hook-free) */
  const all = (el: unknown, out: El[] = []): El[] => {
    if (Array.isArray(el)) { for (const x of el) all(x, out); return out }
    if (!el || typeof el !== 'object' || !('props' in el)) return out
    const e = el as El
    if (typeof e.type === 'function') return all((e.type as (p: unknown) => unknown)(e.props), out)
    out.push(e); all(e.props.children, out); return out
  }
  const dt = () => { const d: Record<string, string> = {}; return { setData: (k: string, v: string) => { d[k] = v }, getData: (k: string) => d[k] ?? '', effectAllowed: '', dropEffect: '' } }
  const ev = (dataTransfer: ReturnType<typeof dt>) => ({ dataTransfer, preventDefault: noop }) as unknown as React.DragEvent
  const setup = () => {
    const moves: [number, number][] = []
    const els = all(<Table columns={[{ title: 'Name', cell: (r: string) => r }]} rows={['a', 'b', 'c']} empty="none" onMove={(a, b) => moves.push([a, b])} />)
    const handles = els.filter((e) => e.props['aria-label'] === 'Drag to reorder')
    const rows = els.filter((e) => e.type === 'tr' && e.props.onDrop)
    return { moves, handles, rows }
  }
  test('onMove: a draggable handle first in each row, an untitled column; none without it', () => {
    const { handles, rows } = setup()
    expect(handles).toHaveLength(3); expect(rows).toHaveLength(3)
    expect(handles.every((h) => h.props.draggable === true)).toBe(true)
    expect(t()).not.toContain('Drag to reorder')
    expect(t({ onMove: noop }).match(/<td/g)).toHaveLength(4)
    expect(t({ onMove: noop }).match(/<th scope="col"/g)).toHaveLength(1)
  })
  test('a drop on another row moves the dragged one there; on itself, or a drag from elsewhere, nothing', () => {
    const { moves, handles, rows } = setup()
    const d = dt(); (handles[0]!.props.onDragStart as (e: unknown) => void)(ev(d))
    ;(rows[2]!.props.onDrop as (e: unknown) => void)(ev(d))
    expect(moves).toEqual([[0, 2]])
    const self = dt(); (handles[1]!.props.onDragStart as (e: unknown) => void)(ev(self))
    ;(rows[1]!.props.onDrop as (e: unknown) => void)(ev(self))
    ;(rows[1]!.props.onDrop as (e: unknown) => void)(ev(dt())) // a file or text dragged in
    expect(moves).toEqual([[0, 2]])
  })
  test('a plain click on the handle doesn\'t open the row; elsewhere in the row it does', () => {
    const picked: string[] = []
    const els = all(<Table columns={[{ title: 'Name', cell: (r: string) => r }]} rows={['a']} empty="none" onMove={noop} onSelect={(r) => picked.push(r)} />)
    const click = els.find((e) => e.type === 'tr' && e.props.onClick)!.props.onClick as (e: unknown) => void
    const at = (sel: string | null) => ({ target: { closest: (q: string) => (sel && q.split(',').includes(sel) ? {} : null) } })
    click(at('[draggable]'))
    expect(picked).toEqual([])
    click(at(null))
    expect(picked).toEqual(['a'])
  })
})

describe('Drawer', () => {
  test('a labelled dialog with its title and a close button', () => {
    const h = html(<Drawer title="Key 0x1" onClose={noop}>body</Drawer>)
    expect(h).toContain('role="dialog"')
    expect(h).toContain('aria-label="Key 0x1"')
    expect(h).toContain('>Key 0x1<')
    expect(h).toMatch(/<button[^>]*aria-label="Close"/)
    expect(h).toContain('body')
  })
})
