import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { parseKeyList, type Contact, type Group } from '@evmb/workspace'
import { fetchStatus, myKeys } from '../src/contacts/view'
import { ContactDetail } from '../src/contacts/ContactDetail'
import { GroupDetail } from '../src/contacts/GroupDetail'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const done = async () => {}
const A = '0x1111111111111111111111111111111111111111'
const B = '0x2222222222222222222222222222222222222222'
const H = '0x3333333333333333333333333333333333333333' as const
const MIN = 60_000
const key = (id: string, label: string, k: string, addedAt = Date.now() - 5 * MIN) => ({ id, label, key: k, addedAt })
const contact = (o: Partial<Contact>): Contact =>
  ({ id: 'x', kind: 'person', name: 'X', color: '#107569', source: 'manual', keys: [], url: '', urlKeys: [], ...o })
const me = contact({ id: 'me', kind: 'self', name: 'You', keys: [key('k1', 'Laptop', A)], heldLabels: { [H.toLowerCase()]: 'This browser' } })
const jordan = contact({ id: 'p1', name: 'Jordan Lee', keys: [key('k1', 'Phone', A), key('k2', 'Laptop', B)] })
const ana = contact({ id: 'p2', name: 'Ana Ruiz', source: 'url', url: 'https://keys.example/ana.json', urlKeys: [key('u1', 'Desk', B)], fetchedAt: Date.now() - 2 * MIN })
const groups: Group[] = [{ id: 'g1', name: 'Finance', color: '#6941C6', members: ['p1', 'p2'] }, { id: 'g2', name: 'Ops', color: '#B54708', members: [] }]
const contacts = [me, jordan, ana]
const props = { contacts, groups, held: [] as `0x${string}`[], access: [], onSave: done, onSaveGroup: done, onDelete: done, onFetch: done, onOpenChain: noop, onNotice: noop }
const detail = (c: Contact, o: Partial<typeof props> & { onGenerate?(): void; onImport?(): void } = {}) => html(<ContactDetail contact={c} {...props} {...o} />)

describe('contact detail', () => {
  test('a person with two keys: labels, shortened keys, Added, source segment, groups, summary', () => {
    const h = detail(jordan)
    for (const t of ['Person', 'value="Jordan Lee"', 'Save name', 'Delete', 'Phone', 'Laptop', '0x1111…1111', '0x2222…2222', 'Added 5 min ago', 'Listed here', 'From a URL', 'Add key', 'Groups', 'Finance', 'Remove from Finance', 'Choose a group…', 'Ops', 'Remove key Phone'])
      expect(h).toContain(t)
    expect(h).toContain('2 keys · 1 group · access to 0 chains')
    expect(h).toMatch(/role="radio" aria-checked="true"[^>]*>Listed here/)
    expect(h).not.toContain('Fetch now')
    expect(h).not.toContain('Generate key')
  })

  test('a url contact: URL field, Fetch now, From URL rows, no add-key form', () => {
    const h = detail(ana)
    for (const t of ['value="https://keys.example/ana.json"', 'Save URL', 'Fetch now', 'From URL', 'Desk', '1 key from a URL · 1 group · access to 0 chains', 'Fetched 2 min ago · 1 key found'])
      expect(h).toContain(t)
    expect(h).toMatch(/role="radio" aria-checked="true"[^>]*>From a URL/)
    expect(h).not.toContain('Add key')
    expect(h).not.toContain('Remove key Desk')
  })

  test('fetch status copy', () => {
    const now = Date.now()
    expect(fetchStatus(contact({ source: 'url' }), now)).toEqual({ text: 'Add the URL where this contact publishes their public keys.', warn: true })
    expect(fetchStatus(contact({ source: 'url', url: 'https://x' }), now)).toEqual({ text: 'Not fetched yet.', warn: true })
    expect(fetchStatus(contact({ source: 'url', url: 'https://x', fetchedAt: now - 3 * MIN, fetchError: 'HTTP 404' }), now))
      .toEqual({ text: 'Couldn’t reach this URL 3 min ago. Using the last keys it returned.', warn: true })
    expect(fetchStatus(contact({ source: 'url', url: 'https://x', fetchedAt: now, urlKeys: [key('a', 'a', A), key('b', 'b', B)] }), now))
      .toEqual({ text: 'Fetched just now · 2 keys found', warn: false })
    expect(detail(contact({ source: 'url' }))).toContain('Add the URL where this contact publishes their public keys.')
  })

  test('empty keys copy for both sources, and Not in any groups', () => {
    const manual = detail(contact({ id: 'p9', name: 'Sam' }))
    expect(manual).toContain('No keys yet, so this contact can’t be given access.')
    expect(manual).toContain('Not in any groups')
    expect(manual).toContain('no keys · 0 groups · access to 0 chains')
    expect(detail(contact({ id: 'p9', source: 'url', url: 'https://x' }))).toContain('No keys from the URL yet, so this contact can’t be given access.')
  })

  test('You: held rows first, marked held, editable label, no remove; no Delete; key actions', () => {
    const h = detail(me, { held: [H] })
    for (const t of ['You (your own keys)', 'held', 'value="This browser"', 'Generate key', 'Import key…', 'Copy my keys', 'Remove key Laptop', '2 keys · 0 groups · access to 0 chains'])
      expect(h).toContain(t)
    expect(h.indexOf('0x3333…3333')).toBeLessThan(h.indexOf('0x1111…1111'))
    expect(h).not.toContain('Remove key This browser')
    expect(h).not.toContain('Save name')
    expect(h).not.toContain('>Delete<')
    expect(h).toMatch(/disabled=""[^>]*value="You"/)
  })

  test('Copy my keys: effective keys then held, held labelled, a valid key list', () => {
    const k = myKeys(me, [H])
    expect(k).toEqual([{ label: 'Laptop', key: A }, { label: 'This browser', key: H }])
    expect(myKeys({ ...me, heldLabels: undefined }, [H])[1]!.label).toBe('This browser')
    // the held address is listed once even when the URL also lists it
    expect(myKeys({ ...me, source: 'url', urlKeys: [key('u', 'Desk', H)] }, [H])).toEqual([{ label: 'Desk', key: H }])
    expect(parseKeyList({ keys: k }, 0).map((e) => e.key)).toEqual([A, H])
  })

  test('Has access to: [] shows No chains yet; rows show chain and role', () => {
    expect(detail(jordan)).toContain('No chains yet')
    const h = detail(jordan, { access: [{ chainId: 'c1', name: 'Payroll', role: 'Write' }] })
    expect(h).toContain('Payroll')
    expect(h).toContain('Write')
    expect(h).toContain('access to 1 chain')
    expect(h).not.toContain('No chains yet')
  })
})

describe('group detail', () => {
  const g = (o: Partial<Parameters<typeof GroupDetail>[0]> = {}) =>
    html(<GroupDetail group={groups[0]!} contacts={contacts} groups={groups} held={[]} access={[]} onSave={done} onDelete={done} onOpenChain={noop} {...o} />)
  test('members with remove, add-member select, summary, access', () => {
    const h = g()
    for (const t of ['value="Finance"', 'Save name', 'Delete', 'Members', 'Jordan Lee', 'Ana Ruiz', 'Remove Jordan Lee from Finance', 'Choose a contact…', '>You<', 'Has access to', 'No chains yet', '2 keys', '1 key · from URL'])
      expect(h).toContain(t)
    expect(h).toContain('Group · 2 members · 2 keys')
  })
  test('an empty group', () => {
    const h = g({ group: groups[1]! })
    expect(h).toContain('No members yet.')
    expect(h).toContain('Group · 0 members · no keys')
  })
})
