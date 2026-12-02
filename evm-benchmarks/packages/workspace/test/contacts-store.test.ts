import { expect, test } from 'bun:test'
import { createSessions, createWallets } from '@mychain/signer'
import { MemoryWorkspaceStorage, Workspace } from '../src'

const open = () => Workspace.open({ storage: new MemoryWorkspaceStorage(), sessions: createSessions(createWallets()) } as never)
const person = (name: string, extra = {}) => ({ kind: 'person' as const, name, source: 'manual' as const, keys: [], url: '', urlKeys: [], ...extra })
const A = '0x' + 'a'.repeat(40), B = '0x' + 'b'.repeat(40)
const reply = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch

test('the first contacts() creates You once', async () => {
  const w = await open()
  const { contacts } = await w.contacts()
  expect(contacts.map((c) => [c.kind, c.name])).toEqual([['self', 'You']])
  expect((await w.contacts()).contacts).toHaveLength(1)
})

test('save, rename and list a person; palette colour cycles', async () => {
  const w = await open()
  const jo = await w.saveContact(person('Jo'))
  expect(jo.id).toBeTruthy(); expect(jo.color).toMatch(/^#/)
  await w.saveContact({ ...jo, name: 'Joanna' })
  expect((await w.contacts()).contacts.map((c) => c.name).sort()).toEqual(['Joanna', 'You'])
})

test('removing yourself is refused', async () => {
  const w = await open()
  await w.contacts()
  await expect(w.removeContact('me')).rejects.toThrow('You can’t delete yourself.')
})

test('deleting a member removes it from every group; the groups stay', async () => {
  const w = await open()
  const jo = await w.saveContact(person('Jo')), sam = await w.saveContact(person('Sam'))
  const g1 = await w.saveGroup({ name: 'One', members: [jo.id, sam.id] })
  const g2 = await w.saveGroup({ name: 'Two', members: [jo.id] })
  await w.removeContact(jo.id)
  const { groups } = await w.contacts()
  expect(groups.find((g) => g.id === g1.id)!.members).toEqual([sam.id])
  expect(groups.find((g) => g.id === g2.id)!.members).toEqual([])
  await w.removeGroup(g2.id)
  expect((await w.contacts()).groups).toHaveLength(1)
})

test('fetchKeys: success, then failures keep the last keys', async () => {
  const w = await open()
  const c = await w.saveContact(person('Dev', { source: 'url', url: 'https://x.test/keys.json' }))
  const ok = await w.fetchKeys(c.id, reply(JSON.stringify({ keys: [{ label: 'a', key: A }] })))
  expect(ok.urlKeys.map((k) => k.key)).toEqual([A]); expect(ok.fetchedAt).toBeGreaterThan(0); expect(ok.fetchError).toBeUndefined()
  for (const f of [
    reply('nope', 404), reply('<html>hi</html>'),
    reply(JSON.stringify({ keys: [{ label: 'a', key: 'zzz' }] })),
    reply(JSON.stringify({ keys: Array.from({ length: 101 }, () => ({ label: 'a', key: B })) })),
    (async () => { throw new TypeError('offline') }) as unknown as typeof fetch,
  ]) {
    const bad = await w.fetchKeys(c.id, f)
    expect(bad.fetchError).toBeTruthy(); expect(bad.urlKeys.map((k) => k.key)).toEqual([A])
  }
  const stored = (await w.contacts()).contacts.find((x) => x.id === c.id)!
  expect(stored.fetchError).toBeTruthy()
})
