import type { Address } from 'viem'
import { resolve, type Contact, type Group, type Ref } from '@evmb/workspace'
import { initials } from '../chains/view'

export { initials }

export type ContactRow = { ref: Ref; name: string; initials: string; color: string; round: boolean; tag?: 'YOU'; count: number; problem?: string }
export type ContactSection = { title: 'You' | 'People' | 'Devices' | 'Groups'; empty: string; rows: ContactRow[] }

/** The prototype's contacts list: You, People, Devices, Groups, each filtered by `query` (name, case-insensitive). */
export function contactRows(contacts: Contact[], groups: Group[], held: Address[], query: string): ContactSection[] {
  const q = query.trim().toLowerCase()
  const match = (x: { name: string }) => x.name.toLowerCase().includes(q)
  // ponytail: by name; records carry no creation time for the prototype's creation order
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  const empty = (copy: string) => (q === '' ? copy : 'No matches')
  const row = (c: Contact): ContactRow => {
    const ref: Ref = { kind: 'contact', id: c.id }
    const r = resolve(ref, contacts, groups, held)
    return { ref, name: c.name, initials: initials(c.name), color: c.color, round: c.kind !== 'device', ...(c.kind === 'self' && { tag: 'YOU' as const }), count: r.addresses.length, problem: r.problems[0] }
  }
  const of = (kind: Contact['kind']) => contacts.filter((c) => c.kind === kind && match(c)).sort(byName).map(row)
  return [
    { title: 'You', empty: empty('Not found'), rows: of('self') },
    { title: 'People', empty: empty('No people yet'), rows: of('person') },
    { title: 'Devices', empty: empty('No devices yet'), rows: of('device') },
    {
      title: 'Groups', empty: empty('No groups yet'),
      rows: groups.filter(match).sort(byName).map((g) => ({ ref: { kind: 'group', id: g.id }, name: g.name, initials: initials(g.name), color: g.color, round: false, count: g.members.length })),
    },
  ]
}
