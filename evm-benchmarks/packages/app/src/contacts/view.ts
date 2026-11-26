import type { Address } from 'viem'
import { effectiveKeys, keyAddress, resolve, type Contact, type Group, type Ref } from '@evmb/workspace'
import { ago, initials, plural } from '../chains/view'

export { initials }

/** The prototype's keysLabel. */
export const keysLabel = (n: number) => (n === 0 ? 'no keys' : plural(n, 'key', 'keys'))

/** A held key's label on You (default `This browser`). */
export const heldLabel = (c: Contact, a: string) => c.heldLabels?.[a.toLowerCase()] ?? 'This browser'

/** The prototype's fetch status line for a url contact (`warn`: amber, else green). */
export function fetchStatus(c: Contact, now: number): { text: string; warn: boolean } {
  if (c.url === '') return { text: 'Add the URL where this contact publishes their public keys.', warn: true }
  if (c.fetchedAt === undefined) return { text: 'Not fetched yet.', warn: true }
  if (c.fetchError) return { text: 'Couldn’t reach this URL ' + ago(now, c.fetchedAt) + '. Using the last keys it returned.', warn: true }
  return { text: 'Fetched ' + ago(now, c.fetchedAt) + ' · ' + keysLabel(effectiveKeys(c).length) + ' found', warn: false }
}

/** Copy my keys: You's effective keys, then the held ones not already listed (by address). */
export function myKeys(c: Contact, held: string[]): { label: string; key: string }[] {
  const listed = effectiveKeys(c).map(({ label, key }) => ({ label, key }))
  const seen = new Set(listed.map((k) => keyAddress(k.key)?.toLowerCase()))
  return [...listed, ...held.filter((a) => !seen.has(a.toLowerCase())).map((a) => ({ label: heldLabel(c, a), key: a }))]
}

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
      rows: groups.filter(match).sort(byName).map((g) => ({ ref: { kind: 'group', id: g.id }, name: g.name, initials: initials(g.name), color: g.color, round: false, count: g.members.filter((id) => contacts.some((c) => c.id === id)).length })),
    },
  ]
}
