import type { Address } from 'viem'
import type { SerializedState } from 'webevm'
import type { Contact, Group } from './contacts'

export type ChainRecord = {
  id: string; name: string; desc: string; createdAt: number
  /**
   * unfinished: the create request may have redeemed a code but the chain wasn't confirmed; retryDeploy resends it.
   * shared: a cloud chain added by its id (openShared), no dump, no `by`; listed only for the keys in `sharedBy`.
   */
  status: 'local' | 'unfinished' | 'deployed' | 'shared'; dump?: SerializedState; deployedAt?: number; error?: string
  /** the key that sent its deploy (its grant is that key's), or a local chain's first install; none on records from before it was kept */
  by?: Address
  /** a local (or unfinished) chain's own Aliases, set up at createChain; the deploy sends it and the worker serves the chain through it */
  aliases?: Address
  /** shared records: every key on this browser that added it (one record per chain id) */
  sharedBy?: Address[]
}
/** A contract source being edited in this browser (any key's); `from`: the recipe it was forked from. */
/** `routes`: the Routes tab's mapping text, when edited. */
export type Draft = { id: string; name: string; source: string; from?: string; routes?: string; updatedAt: number }
export type WorkspaceStorage = {
  load(): Promise<ChainRecord[]>; save(c: ChainRecord): Promise<void>; remove(id: string): Promise<void>
  loadDrafts(): Promise<Draft[]>; saveDraft(d: Draft): Promise<void>; removeDraft(id: string): Promise<void>
  loadContacts(): Promise<Contact[]>; saveContact(c: Contact): Promise<void>; removeContact(id: string): Promise<void>
  loadGroups(): Promise<Group[]>; saveGroup(g: Group): Promise<void>; removeGroup(id: string): Promise<void>
}

export class MemoryWorkspaceStorage implements WorkspaceStorage {
  private chains = new Map<string, ChainRecord>()
  async load() { return [...this.chains.values()].map((c) => structuredClone(c)) }
  async save(c: ChainRecord) { this.chains.set(c.id, structuredClone(c)) }
  async remove(id: string) { this.chains.delete(id) }
  private drafts = new Map<string, Draft>()
  async loadDrafts() { return [...this.drafts.values()].map((d) => structuredClone(d)) }
  async saveDraft(d: Draft) { this.drafts.set(d.id, structuredClone(d)) }
  async removeDraft(id: string) { this.drafts.delete(id) }
  private contacts = new Map<string, Contact>()
  async loadContacts() { return [...this.contacts.values()].map((c) => structuredClone(c)) }
  async saveContact(c: Contact) { this.contacts.set(c.id, structuredClone(c)) }
  async removeContact(id: string) { this.contacts.delete(id) }
  private groups = new Map<string, Group>()
  async loadGroups() { return [...this.groups.values()].map((g) => structuredClone(g)) }
  async saveGroup(g: Group) { this.groups.set(g.id, structuredClone(g)) }
  async removeGroup(id: string) { this.groups.delete(id) }
}

/** IndexedDB database "evmb-workspace": object stores "chains" (ChainRecord by id) "drafts" (Draft by id, v2), "contacts" and "groups" (v3). */
export class IndexedDbWorkspaceStorage implements WorkspaceStorage {
  private db: Promise<IDBDatabase> | undefined

  private open(): Promise<IDBDatabase> {
    const p = (this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('evmb-workspace', 3)
      req.onupgradeneeded = () => {
        for (const s of ['chains', 'drafts', 'contacts', 'groups']) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: 'id' })
      }
      // a tab still open on an older version holds the upgrade until it closes
      req.onblocked = () => reject(new Error('Close other tabs of this app, then reload.'))
      req.onsuccess = () => {
        // a newer version opening in another tab: let it upgrade; the next call here reopens
        req.result.onversionchange = () => { req.result.close(); if (this.db === p) this.db = undefined }
        resolve(req.result)
      }
      req.onerror = () => reject(req.error)
    }))
    return p
  }

  private async run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest, store = 'chains'): Promise<T> {
    const tx = (await this.open()).transaction(store, mode)
    const req = op(tx.objectStore(store))
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(req.result as T)
      tx.onerror = tx.onabort = () => reject(tx.error ?? req.error)
    })
  }

  load() { return this.run<ChainRecord[]>('readonly', (s) => s.getAll()) }
  async save(c: ChainRecord) { await this.run('readwrite', (s) => s.put(c)) }
  async remove(id: string) { await this.run('readwrite', (s) => s.delete(id)) }
  loadDrafts() { return this.run<Draft[]>('readonly', (s) => s.getAll(), 'drafts') }
  async saveDraft(d: Draft) { await this.run('readwrite', (s) => s.put(d), 'drafts') }
  async removeDraft(id: string) { await this.run('readwrite', (s) => s.delete(id), 'drafts') }
  loadContacts() { return this.run<Contact[]>('readonly', (s) => s.getAll(), 'contacts') }
  async saveContact(c: Contact) { await this.run('readwrite', (s) => s.put(c), 'contacts') }
  async removeContact(id: string) { await this.run('readwrite', (s) => s.delete(id), 'contacts') }
  loadGroups() { return this.run<Group[]>('readonly', (s) => s.getAll(), 'groups') }
  async saveGroup(g: Group) { await this.run('readwrite', (s) => s.put(g), 'groups') }
  async removeGroup(id: string) { await this.run('readwrite', (s) => s.delete(id), 'groups') }
}
