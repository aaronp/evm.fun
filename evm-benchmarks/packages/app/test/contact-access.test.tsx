import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { AccessView, Contact, Group } from '@evmb/workspace'
import { accessOf, grantNotice, grantRef } from '../src/contacts/access'
import { AccessSection } from '../src/chains/AccessSection'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const C = '0xcccccccccccccccccccccccccccccccccccccccc'
const D = '0xdddddddddddddddddddddddddddddddddddddddd'
const contact = (id: string, name: string, keys: string[]): Contact =>
  ({ id, kind: 'person', name, color: '#000', source: 'manual', keys: keys.map((key, i) => ({ id: String(i), label: 'k' + i, key, addedAt: 0 })), url: '', urlKeys: [] })
const priya = contact('priya', 'Priya Shah', [A, B.toUpperCase().replace('0X', '0x')])
const sam = contact('sam', 'Sam', [C])
const dee = contact('dee', 'Dee', [D])
const empty = contact('nil', 'Nobody', [])
const contacts = [priya, sam, dee, empty]
const groups: Group[] = [{ id: 'g', name: 'Ops', color: '#000', members: ['sam', 'dee'] }, { id: 'e', name: 'Empty', color: '#000', members: [] }]
const v = (admin: string, members: [string, 'writer' | 'reader'][]): AccessView => ({ admin: admin as never, members: members.map(([address, role]) => ({ address: address as never, role })), me: 'admin' })

describe('access by contact', () => {
  const views = new Map([
    ['c1', { name: 'Ledger', view: v(A.toUpperCase().replace('0X', '0x'), [[C, 'reader'], [D, 'reader']]) }],
    ['c2', { name: 'Tracker', view: v(D, [[B, 'writer'], [C, 'reader']]) }],
    ['c3', { name: 'Other', view: v(D, []) }],
  ])

  test('accessOf: Owner for the admin, best role with (some keys), group of readers, chains not read absent', () => {
    expect(accessOf({ kind: 'contact', id: 'priya' }, views, contacts, groups, [])).toEqual([
      { chainId: 'c1', name: 'Ledger', role: 'Owner (some keys)' },
      { chainId: 'c2', name: 'Tracker', role: 'Write (some keys)' },
    ])
    expect(accessOf({ kind: 'group', id: 'g' }, views, contacts, groups, [])).toEqual([
      { chainId: 'c1', name: 'Ledger', role: 'Read' },
      { chainId: 'c2', name: 'Tracker', role: 'Owner' },
      { chainId: 'c3', name: 'Other', role: 'Owner (some keys)' },
    ])
    expect(accessOf({ kind: 'contact', id: 'sam' }, new Map([...views].slice(0, 1)), contacts, groups, [])).toEqual([{ chainId: 'c1', name: 'Ledger', role: 'Read' }])
    expect(accessOf({ kind: 'contact', id: 'nil' }, views, contacts, groups, [])).toEqual([])
  })

  test('accessOf: a key in the admin group is Owner', () => {
    const vs = new Map([['c1', { name: 'Root', view: { admin: D, members: [{ address: A, role: 'admin' }], me: 'admin' } as never }]])
    expect(accessOf({ kind: 'contact', id: 'priya' }, vs, contacts, groups, [])).toEqual([{ chainId: 'c1', name: 'Root', role: 'Owner (some keys)' }])
  })

  test('grantNotice', () => {
    expect(grantNotice({ granted: [A, B] as never, skipped: [C] as never, failed: [{ address: D as never, reason: 'x' }, { address: A as never, reason: 'y' }] }, 'write'))
      .toBe('Gave 2 keys Write access. 1 already had it. 2 failed: x')
    expect(grantNotice({ granted: [A] as never, skipped: [], failed: [] }, 'read')).toBe('Gave 1 keys Read access.')
  })

  test('grantRef grants the resolved addresses and re-reads access; an empty resolution sends nothing', async () => {
    const calls: unknown[] = []
    const ws = {
      grantMany: async (...a: unknown[]) => { calls.push(a); return { granted: [A], skipped: [], failed: [] } as never },
      access: async () => views.get('c1')!.view,
    }
    const r = await grantRef(ws, 'c1', { kind: 'group', id: 'g' }, 'read', contacts, groups, [])
    const [call] = calls as [string, string[], string][]
    expect([call![0], call![1].map((x) => x.toLowerCase()), call![2]]).toEqual(['c1', [C, D], 'read'])
    expect(r.view).toBe(views.get('c1')!.view)
    expect(r.notice).toBe('Gave 1 keys Read access.')
    calls.length = 0
    await expect(grantRef(ws, 'c1', { kind: 'contact', id: 'nil' }, 'read', contacts, groups, [])).rejects.toThrow('No keys yet, so this contact can’t be given access.')
    const web: Contact = { ...empty, id: 'web', name: 'Web', source: 'url', url: 'https://k.example' }
    await expect(grantRef(ws, 'c1', { kind: 'contact', id: 'web' }, 'read', [...contacts, web], groups, [])).rejects.toThrow('No keys from the URL yet, so this contact can’t be given access.')
    await expect(grantRef(ws, 'c1', { kind: 'group', id: 'e' }, 'read', contacts, groups, [])).rejects.toThrow('Group has no members')
    expect(calls).toEqual([])
  })

  test('AccessSection shows the Contact or group picker and member names over short addresses', () => {
    const g = globalThis as { location?: unknown }
    g.location = { origin: 'http://localhost:5174', pathname: '/' }
    const h = html(<AccessSection id="c1" access={v(D, [[B, 'writer']])} me={D} contacts={contacts} groups={groups} held={[]} onChange={async () => {}} onGrant={async () => {}} />)
    delete g.location
    expect(h).toContain('Contact or group')
    expect(h).not.toContain('Works after you deploy')
    delete g.location
    g.location = { origin: 'http://localhost:5174', pathname: '/' }
    const local = html(<AccessSection id="c1" local access={v(D, [])} me={D} held={[]} onChange={async () => {}} />)
    expect(local).toContain('Works after you deploy.')
    expect(local).not.toContain('carry over')
    delete g.location
    expect(h).toContain('>Choose a contact or group…</option>')
    expect(h).toContain('>Priya Shah</option>')
    expect(h).toContain('>Ops</option>')
    expect(h).toMatch(/>Priya Shah<\/span><span[^>]*>0xbbbb…bbbb</)
    expect(h).toMatch(/>Dee<\/span><span[^>]*>0xdddd…dddd</)
  })
})
