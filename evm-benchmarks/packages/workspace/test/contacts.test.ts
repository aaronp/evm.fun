import { expect, test } from 'bun:test'
import { privateKeyToAccount } from 'viem/accounts'
import { getAddress } from 'viem'
import {
  SELF_ID, checkContactName, checkDeleteContact, checkGroupName, checkKey, keyAddress, keyListJson, nameFor, parseKeyList, resolve,
  type Contact, type Group
} from '../src/contacts'

const acct = (n: number) => privateKeyToAccount(('0x' + n.toString(16).padStart(64, '0')) as `0x${string}`)
const A = acct(1), B = acct(2), C = acct(3)
const ke = (key: string, label = 'k') => ({ id: key, label, key, addedAt: 0 })
const contact = (o: Partial<Contact> & { id: string; name: string }): Contact =>
  ({ kind: 'person', color: '#000', source: 'manual', keys: [], url: '', urlKeys: [], ...o })

test('name checks', () => {
  const cs = [contact({ id: 'a', name: 'Sue' })]
  const gs: Group[] = [{ id: 'g', name: 'Ops', color: '#000', members: [] }]
  expect(checkContactName(cs, '  ')).toBe('Give the contact a name.')
  expect(checkContactName(cs, ' sUe ')).toBe('There’s already a contact called “sUe”.')
  expect(checkContactName(cs, 'sue', 'a')).toBeUndefined()
  expect(checkGroupName(gs, '')).toBe('Give the group a name.')
  expect(checkGroupName(gs, 'OPS')).toBe('There’s already a group called “OPS”.')
  expect(checkGroupName(gs, 'ops', 'g')).toBeUndefined()
  expect(checkDeleteContact('me')).toBe('You can’t delete yourself.')
  expect(checkDeleteContact('a')).toBeUndefined()
})

test('keyAddress: address, public key, junk', () => {
  expect(keyAddress(A.address.toLowerCase())).toBe(A.address)
  expect(keyAddress(A.publicKey)).toBe(A.address)
  expect(keyAddress('0x1234')).toBeUndefined()
  expect(keyAddress('nope')).toBeUndefined()
})

test('checkKey order and messages', () => {
  const c = contact({ id: 'a', name: 'Sue', keys: [ke(A.address)] })
  expect(checkKey(c, ' ', 'x')).toBe('Add a label so you can tell keys apart.')
  expect(checkKey(c, 'l', ' ')).toBe('Paste a public key.')
  expect(checkKey(c, 'l', '0x12 34')).toBe('A key can’t contain spaces.')
  expect(checkKey(c, 'l', '0x1234')).toBe('That isn’t an address or a public key.')
  expect(checkKey(c, 'l', B.address)).toBeUndefined()
  // whitespace + uppercase + public key of an already-listed address
  expect(checkKey(c, 'l', ' ' + A.publicKey.toUpperCase().replace('0X', '0x') + ' ')).toBe('That key is already listed.')
  expect(checkKey(c, 'l', A.address.toLowerCase())).toBe('That key is already listed.')
  const me = contact({ id: SELF_ID, kind: 'self', name: 'Me' })
  expect(checkKey(me, 'l', B.address, [B.address])).toBe('That key is already listed.')
})

test('resolve: manual, url with error, empty, group', () => {
  const sue = contact({ id: 's', name: 'Sue', keys: [ke(A.publicKey), ke(A.address.toLowerCase()), ke(B.address)] })
  const url = contact({ id: 'u', name: 'Url', source: 'url', urlKeys: [ke(C.address)], fetchError: 'x' })
  const urlEmpty = contact({ id: 'ue', name: 'UE', source: 'url', fetchError: 'x' })
  const none = contact({ id: 'n', name: 'None' })
  const cs = [sue, url, urlEmpty, none]
  const r = (id: string, kind: 'contact' | 'group' = 'contact', gs: Group[] = []) => resolve({ kind, id }, cs, gs, [])
  expect(r('s')).toEqual({ name: 'Sue', addresses: [A.address, B.address], problems: [] })
  expect(r('u').problems).toEqual(['Key URL unreachable, using last known keys'])
  expect(r('ue').problems).toEqual(['No keys fetched from the URL yet', 'Key URL unreachable, using last known keys'])
  expect(r('n').problems).toEqual(['No public keys yet'])
  const gs: Group[] = [
    { id: 'g', name: 'G', color: '#000', members: ['s', 'u', 'n', 'ue'] },
    { id: 'e', name: 'E', color: '#000', members: [] }
  ]
  const g = r('g', 'group', gs)
  expect(g.addresses).toEqual([A.address, B.address, C.address])
  expect(g.problems).toEqual(['Url: key url unreachable, using last known keys', 'None: no public keys yet', 'UE: no keys fetched from the url yet'])
  expect(r('e', 'group', gs).problems).toEqual(['Group has no members'])
})

test('resolve: a group member id with no contact (deleted in another tab) is skipped', () => {
  const sue = contact({ id: 's', name: 'Sue', keys: [ke(A.address)] })
  const gs: Group[] = [
    { id: 'g', name: 'G', color: '#000', members: ['gone', 's'] },
    { id: 'o', name: 'O', color: '#000', members: ['gone'] }
  ]
  expect(resolve({ kind: 'group', id: 'g' }, [sue], gs, [])).toEqual({ name: 'G', addresses: [A.address], problems: [] })
  expect(resolve({ kind: 'group', id: 'o' }, [sue], gs, []).problems).toEqual(['Group has no members'])
})

test('resolve self: held once each, with url keys', () => {
  const me = contact({ id: SELF_ID, kind: 'self', name: 'Me', source: 'url', urlKeys: [ke(A.address), ke(C.publicKey)] })
  const res = resolve({ kind: 'contact', id: SELF_ID }, [me], [], [A.address.toLowerCase() as `0x${string}`, B.address])
  expect(res.addresses).toEqual([A.address, C.address, B.address])
  expect(res.problems).toEqual([])
})

test('parseKeyList / keyListJson', () => {
  const entries = parseKeyList({ keys: [{ label: 'a', key: A.publicKey }, { label: 'b', key: B.address }] }, 7)
  expect(entries.map((e) => [e.label, e.key, e.addedAt])).toEqual([['a', A.publicKey, 7], ['b', B.address, 7]])
  expect(() => parseKeyList({}, 0)).toThrow('bad key list')
  expect(() => parseKeyList({ keys: [{ label: 'a', key: 'zz' }] }, 0)).toThrow('bad key list')
  const many = Array.from({ length: 101 }, () => ({ label: 'a', key: A.address }))
  expect(() => parseKeyList({ keys: many }, 0)).toThrow('bad key list')
  expect(parseKeyList({ keys: many.slice(0, 100) }, 0)).toHaveLength(100)
  const json = keyListJson(entries)
  expect(json).toBe(JSON.stringify({ keys: [{ label: 'a', key: A.publicKey }, { label: 'b', key: B.address }] }, null, 2))
  expect(parseKeyList(JSON.parse(json), 7).map((e) => e.key)).toEqual(entries.map((e) => e.key))
})

test('nameFor: by public-key address and by held address', () => {
  const sue = contact({ id: 's', name: 'Sue', keys: [ke(A.publicKey)] })
  const me = contact({ id: SELF_ID, kind: 'self', name: 'Me' })
  expect(nameFor(A.address.toLowerCase(), [me, sue], [B.address])).toBe('Sue')
  expect(nameFor(B.address, [me, sue], [B.address])).toBe('Me')
  expect(nameFor(C.address, [me, sue], [B.address])).toBeUndefined()
  expect(getAddress(A.address)).toBe(A.address)
})
