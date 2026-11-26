import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { checkContactName, checkGroupName, type Contact, type Group } from '@evmb/workspace'
import { contactRows, initials } from '../src/contacts/view'
import { ContactsList } from '../src/contacts/ContactsList'
import { NewContactModal } from '../src/contacts/NewContactModal'
import { NewGroupModal } from '../src/contacts/NewGroupModal'
import { Nav } from '../src/shell/Nav'
import { AppBar } from '../src/shell/AppBar'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const A = '0x1111111111111111111111111111111111111111'
const B = '0x2222222222222222222222222222222222222222'
const H = '0x3333333333333333333333333333333333333333' as const
const key = (k: string) => ({ id: k, label: 'k', key: k, addedAt: 0 })
const contact = (o: Partial<Contact>): Contact =>
  ({ id: 'x', kind: 'person', name: 'X', color: '#107569', source: 'manual', keys: [], url: '', urlKeys: [], ...o })
const contacts: Contact[] = [
  contact({ id: 'me', kind: 'self', name: 'You', color: '#3B5BDB', keys: [key(A)] }),
  contact({ id: 'p1', name: 'Jordan Lee', keys: [key(B)] }),
  contact({ id: 'p2', name: 'Ana Ruiz', source: 'url', url: 'https://x', urlKeys: [key(A)], fetchError: 'HTTP 404' }),
  contact({ id: 'd1', kind: 'device', name: 'Kiosk' }),
]
const groups: Group[] = [{ id: 'g1', name: 'Finance', color: '#6941C6', members: ['p1', 'p2'] }]

describe('contacts', () => {
  test('rows: sections in order, You tagged with held keys counted, problems, group member count', () => {
    const s = contactRows(contacts, groups, [H], '')
    expect(s.map((x) => x.title)).toEqual(['You', 'People', 'Devices', 'Groups'])
    const [you, people, devices, grps] = s
    expect(you!.rows).toEqual([{ ref: { kind: 'contact', id: 'me' }, name: 'You', initials: 'Y', color: '#3B5BDB', round: true, tag: 'YOU', count: 2, problem: undefined }])
    expect(people!.rows.map((r) => r.name)).toEqual(['Ana Ruiz', 'Jordan Lee'])
    expect(people!.rows[0]!.problem).toBe('Key URL unreachable, using last known keys')
    expect(people!.rows[1]!.problem).toBeUndefined()
    expect(devices!.rows[0]).toMatchObject({ name: 'Kiosk', round: false, count: 0, problem: 'No public keys yet' })
    expect(grps!.rows[0]).toMatchObject({ ref: { kind: 'group', id: 'g1' }, initials: 'F', round: false, count: 2 })
    expect(s.map((x) => x.empty)).toEqual(['Not found', 'No people yet', 'No devices yet', 'No groups yet'])
    expect(initials('jordan lee smith')).toBe('JL')
    expect(initials('  ')).toBe('?')
  })

  test('rows: the query filters by name', () => {
    const s = contactRows(contacts, groups, [], ' jor ')
    expect(s.map((x) => x.rows.map((r) => r.name))).toEqual([[], ['Jordan Lee'], [], []])
    expect(s[0]!.empty).toBe('No matches')
  })

  test('list pane renders actions, sections, YOU tag, problem and selection', () => {
    const h = html(<ContactsList sections={contactRows(contacts, groups, [], '')} selected={{ kind: 'group', id: 'g1' }} onPick={noop} onNewContact={noop} onNewGroup={noop} />)
    expect(h).toContain('aria-label="Contacts list"')
    expect(h).toContain('Add contact')
    expect(h).toContain('New group')
    for (const t of ['You', 'People', 'Devices', 'Groups', 'YOU', 'Jordan Lee', 'Key URL unreachable, using last known keys', 'No public keys yet']) expect(h).toContain(t)
    expect(h.match(/aria-current="true"/g)).toHaveLength(1)
    expect(html(<ContactsList sections={contactRows([], [], [], '')} onPick={noop} onNewContact={noop} onNewGroup={noop} />)).toContain('No groups yet')
  })

  test('nav: Contacts first with its count', () => {
    const h = html(<Nav open section="contacts" chainCount={2} contactCount={5} onPick={noop} />)
    const labels = [...h.matchAll(/aria-label="([^"]+)" title/g)].map((m) => m[1])
    expect(labels).toEqual(['Contacts', 'Chains', 'Contracts'])
    expect(h).toMatch(/Contacts<\/span><span[^>]*>5</)
    expect(h).toMatch(/aria-current="page" aria-label="Contacts"/)
  })

  test('app bar: Search contacts only in the contacts section', () => {
    const profile = { open: false, keys: [], onToggle: noop, onChoose: noop, onGenerate: noop, onImport: noop, onLock: noop }
    const bar = (section: 'contacts' | 'chains') => html(<AppBar navOpen onToggleNav={noop} section={section} profile={profile} query="jo" onQuery={noop} />)
    expect(bar('contacts')).toContain('placeholder="Search contacts"')
    expect(bar('contacts')).toContain('value="jo"')
    expect(bar('chains')).not.toContain('Search contacts')
  })

  test('new contact modal: title, intro, kinds, confirm', () => {
    const h = html(<NewContactModal contacts={contacts} onCreate={async () => {}} onClose={noop} />)
    for (const t of ['New contact', 'A person or a device you might give access to.', 'Person', 'Device', 'Create contact', 'This is a']) expect(h).toContain(t)
    expect(h).toContain('placeholder="e.g. Jordan Lee"')
    // ponytail: no DOM in these tests; the modal shows the check it submits with
    expect(checkContactName(contacts, '  ')).toBe('Give the contact a name.')
    expect(checkContactName(contacts, 'jordan lee')).toBe('There’s already a contact called “jordan lee”.')
  })

  test('new group modal: title, intro, confirm', () => {
    const h = html(<NewGroupModal groups={groups} onCreate={async () => {}} onClose={noop} />)
    for (const t of ['New group', 'Give a set of contacts access in one go.', 'Create group']) expect(h).toContain(t)
    expect(h).toContain('placeholder="e.g. Finance"')
    expect(checkGroupName(groups, '')).toBe('Give the group a name.')
  })
})
