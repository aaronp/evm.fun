import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { AccessView, ChainRecord } from '@evmb/workspace'
import { accessErrorCopy, accessRows, chainLink } from '../src/chains/view'
import { changeAccess } from '../src/chains/AccessSection'
import { ChainDetail } from '../src/chains/ChainDetail'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const ADMIN = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa'
const BOB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const CAROL = '0xcccccccccccccccccccccccccccccccccccccccc'
const view = (me: AccessView['me'] = 'admin'): AccessView =>
  ({ admin: ADMIN as never, members: [{ address: BOB as never, role: 'writer' }, { address: CAROL as never, role: 'reader' }], me })
const chain = (o: Partial<ChainRecord> = {}): ChainRecord =>
  ({ id: '4b9a2c1e-7d3f-4e8a-9b0c-1d2e3f4a5b6c', name: 'Ledger', desc: '', createdAt: 0, status: 'deployed', deployedAt: 0, ...o })
const detail = (c: ChainRecord, access?: AccessView) =>
  html(<ChainDetail chain={c} me={ADMIN} access={access} onAccess={async () => {}} onSave={async () => {}} onDeploy={noop} onRetry={noop} />)

describe('who has access', () => {
  test('accessRows puts Admin first without Remove, members with Read/Write, and no Remove on me', () => {
    const rows = accessRows(view(), ADMIN.toLowerCase())
    expect(rows.map((r) => [r.address, r.badge, r.canRemove])).toEqual([[ADMIN, 'Admin', false], [BOB, 'Write', true], [CAROL, 'Read', true]])
    expect(rows[1]!.short).toBe('0xbbbb…bbbb')
    // a writer viewing: no Remove on its own row (BOB given in checksum-ish case)
    expect(accessRows(view('writer'), BOB.toUpperCase().replace('0X', '0x')).find((r) => r.address === BOB)!.canRemove).toBe(false)
    const g = accessRows({ ...view(), members: [{ address: BOB as never, role: 'admin' }] })
    expect(g.map((r) => [r.address, r.badge, r.canRemove])).toEqual([[ADMIN, 'Admin', false], [BOB, 'Admin', false]])
    expect(accessErrorCopy('bad address')).toBe('That isn’t an address.')
    expect(accessErrorCopy('already a writer')).toBe('already a writer')
  })

  test('the section shows wherever me is admin (root and local too), not for a reader', () => {
    const g = globalThis as { location?: unknown }
    g.location = { origin: 'http://localhost:5174', pathname: '/' }
    const h = detail(chain(), view())
    expect(h).toContain('Who has access')
    expect(h).toContain('Read means they can see everything on this chain.')
    expect(h).toContain('>Add<')
    expect(h).toContain('>Remove<')
    expect(h).toContain('>Copy link<')
    expect(h).toContain('http://localhost:5174/?chain=4b9a2c1e-7d3f-4e8a-9b0c-1d2e3f4a5b6c')
    // no Remove on the admin's own row: one Remove each for the two members
    expect(h.match(/>Remove</g)?.length).toBe(2)
    expect(detail(chain({ status: 'shared' }), view())).toContain('Who has access')
    // root and local chains alike: their ChainAccess decides
    expect(detail(chain({ id: 'root', status: 'shared' }), view())).toContain('Who has access')
    expect(detail(chain(), view('reader'))).not.toContain('Who has access')
    expect(detail(chain())).not.toContain('Who has access')
    expect(detail(chain({ status: 'local' }), view())).toContain('Who has access')
    delete g.location
  })

  test('Add with a bad address shows "That isn’t an address."', async () => {
    const calls: unknown[] = []
    const ws = {
      grant: async (...a: unknown[]) => { calls.push(a); throw new Error('bad address') },
      revoke: async () => {}, access: async () => view(),
    }
    await expect(changeAccess(ws, 'x', ' nope ', 'read')).rejects.toThrow('That isn’t an address.')
    expect(calls).toEqual([['x', 'nope', 'read']])
    // success: the fresh access comes back
    const ok = { ...ws, grant: async () => {} }
    expect(await changeAccess(ok, 'x', BOB, 'write')).toEqual(view())
  })

  test('Copy link is <origin><pathname>?chain=<id>', () => {
    expect(chainLink('abc', { origin: 'http://localhost:5174', pathname: '/app/' })).toBe('http://localhost:5174/app/?chain=abc')
  })
})
