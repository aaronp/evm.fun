import { afterEach, expect, test } from 'bun:test'
import { IndexedDbWorkspaceStorage } from '../src'

const g = globalThis as { indexedDB?: unknown }
afterEach(() => { delete g.indexedDB })

/** A fake indexedDB whose open() fires `event` on its request; counts opens. */
function fakeIdb(event: 'onblocked' | 'onsuccess', db: Record<string, unknown> = {}) {
  const fake = { opens: 0, open: () => {
    fake.opens++
    const req: Record<string, any> = { result: db }
    queueMicrotask(() => req[event]())
    return req
  } }
  g.indexedDB = fake
  return fake
}

test('a tab still on the old version blocks the upgrade: open rejects with what to do', async () => {
  fakeIdb('onblocked')
  await expect(new IndexedDbWorkspaceStorage().load()).rejects.toThrow('Close other tabs of this app, then reload.')
})

test('a newer version opening elsewhere closes this connection; the next call reopens', async () => {
  let closed = 0
  const store = { getAll: () => { const r: Record<string, any> = { result: [] }; return r } }
  const db: Record<string, any> = { close: () => closed++, transaction: () => {
    const tx: Record<string, any> = { objectStore: () => store }
    queueMicrotask(() => tx.oncomplete())
    return tx
  } }
  const idb = fakeIdb('onsuccess', db)
  const s = new IndexedDbWorkspaceStorage()
  await s.load()
  db.onversionchange()
  expect(closed).toBe(1)
  await s.load()
  expect(idb.opens).toBe(2)
})
