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
