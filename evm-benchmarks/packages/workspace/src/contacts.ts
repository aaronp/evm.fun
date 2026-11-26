import { getAddress, type Address, type Hex } from 'viem'
import { publicKeyToAddress } from 'viem/utils'

export type KeyEntry = { id: string; label: string; key: string; addedAt: number }
export type Contact = {
  id: string
  kind: 'self' | 'person' | 'device'
  name: string
  color: string
  source: 'manual' | 'url'
  keys: KeyEntry[]
  url: string
  urlKeys: KeyEntry[]
  fetchedAt?: number
  fetchError?: string
  heldLabels?: Record<string, string> // self only: lowercase address → label
}
export type Group = { id: string; name: string; color: string; members: string[] }
export type Ref = { kind: 'contact' | 'group'; id: string }
export type Resolved = { name: string; addresses: Address[]; problems: string[] }

export const SELF_ID = 'me'
const MAX_LIST_KEYS = 100

/** An address or an uncompressed public key → checksummed address; anything else → undefined. */
export const keyAddress = (key: string): Address | undefined => {
  const k = key.trim()
  if (/^0x[0-9a-fA-F]{40}$/.test(k)) return getAddress(k.toLowerCase())
  if (/^0x04[0-9a-fA-F]{128}$/.test(k)) return publicKeyToAddress(k as Hex)
  return undefined
}

export const effectiveKeys = (c: Contact): KeyEntry[] => (c.source === 'url' ? c.urlKeys : c.keys)

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function resolveContact(c: Contact, held: Address[]): Resolved {
  const keys = effectiveKeys(c)
  const seen = new Set<string>()
  const addresses: Address[] = []
  const add = (a: Address | undefined) => {
    if (a && !seen.has(a.toLowerCase())) {
      seen.add(a.toLowerCase())
      addresses.push(a)
    }
  }
  keys.forEach((k) => add(keyAddress(k.key)))
  if (c.id === SELF_ID) held.forEach((a) => add(keyAddress(a)))
  const problems: string[] = []
  if (addresses.length === 0) problems.push(c.source === 'url' ? 'No keys fetched from the URL yet' : 'No public keys yet')
  if (c.source === 'url' && c.fetchError) problems.push('Key URL unreachable, using last known keys')
  return { name: c.name, addresses, problems }
}

export function resolve(ref: Ref, contacts: Contact[], groups: Group[], held: Address[]): Resolved {
  if (ref.kind === 'contact') {
    const c = contacts.find((x) => x.id === ref.id)
    if (!c) throw new Error('bug: unknown contact ' + ref.id)
    return resolveContact(c, held)
  }
  const g = groups.find((x) => x.id === ref.id)
  if (!g) throw new Error('bug: unknown group ' + ref.id)
  // a member id with no contact (deleted in another tab) is skipped
  const members = g.members.flatMap((id) => contacts.filter((c) => c.id === id)).map((c) => resolveContact(c, held))
  const seen = new Set<string>()
  const addresses = members.flatMap((m) => m.addresses).filter((a) => !seen.has(a.toLowerCase()) && !!seen.add(a.toLowerCase()))
  const problems = members.filter((m) => m.problems.length > 0).map((m) => m.name + ': ' + m.problems[0]!.toLowerCase())
  if (members.length === 0) problems.push('Group has no members')
  return { name: g.name, addresses, problems }
}

export const groupsOf = (id: string, groups: Group[]): Group[] => groups.filter((g) => g.members.includes(id))

export function checkContactName(contacts: Contact[], name: string, exceptId?: string): string | undefined {
  if (name.trim() === '') return 'Give the contact a name.'
  if (contacts.some((c) => c.id !== exceptId && sameName(c.name, name))) return 'There’s already a contact called “' + name.trim() + '”.'
}

export function checkGroupName(groups: Group[], name: string, exceptId?: string): string | undefined {
  if (name.trim() === '') return 'Give the group a name.'
  if (groups.some((g) => g.id !== exceptId && sameName(g.name, name))) return 'There’s already a group called “' + name.trim() + '”.'
}

export function checkKey(c: Contact, label: string, key: string, held: Address[] = []): string | undefined {
  const k = key.trim()
  if (label.trim() === '') return 'Add a label so you can tell keys apart.'
  if (k === '') return 'Paste a public key.'
  if (/\s/.test(k)) return 'A key can’t contain spaces.'
  const a = keyAddress(k)
  if (!a) return 'That isn’t an address or a public key.'
  const listed = c.keys.map((e) => keyAddress(e.key))
  if (c.id === SELF_ID) held.forEach((h) => listed.push(keyAddress(h)))
  if (listed.some((l) => l?.toLowerCase() === a.toLowerCase())) return 'That key is already listed.'
}

export const checkDeleteContact = (id: string): string | undefined => (id === SELF_ID ? 'You can’t delete yourself.' : undefined)

/** Validates `{ keys: [{ label, key }] }`; throws 'bad key list'. */
export function parseKeyList(json: unknown, now: number): KeyEntry[] {
  const keys = (json as { keys?: unknown } | null)?.keys
  if (!Array.isArray(keys) || keys.length > MAX_LIST_KEYS) throw new Error('bad key list')
  return keys.map((e) => {
    const { label, key } = (e ?? {}) as { label?: unknown; key?: unknown }
    if (typeof label !== 'string' || typeof key !== 'string' || label.trim() === '' || !keyAddress(key)) throw new Error('bad key list')
    return { id: crypto.randomUUID(), label: label.trim(), key: key.trim(), addedAt: now }
  })
}

export const keyListJson = (entries: { label: string; key: string }[]): string =>
  JSON.stringify({ keys: entries.map(({ label, key }) => ({ label, key })) }, null, 2)

/** Name of the contact owning this address (self owns its held addresses), if any. */
export function nameFor(address: string, contacts: Contact[], held: Address[]): string | undefined {
  const a = keyAddress(address)?.toLowerCase()
  if (!a) return undefined
  return contacts.find((c) => resolveContact(c, held).addresses.some((x) => x.toLowerCase() === a))?.name
}
