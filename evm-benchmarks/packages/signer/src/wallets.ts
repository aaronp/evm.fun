import type { Wallet } from './types'

export type Found = { ok: true; wallet: Wallet; label: string } | { ok: false; reason: 'not-found' }
export interface Wallets {
  register(id: string, wallet: Wallet, label?: string): void
  get(id: string): Found
  list(): { id: string; label: string }[]
}

/** Wallets by opaque id. Re-registering an id replaces it (keeps its list position). */
export function createWallets(): Wallets {
  const m = new Map<string, { wallet: Wallet; label: string }>()
  return {
    register: (id, wallet, label = id) => void m.set(id, { wallet, label }),
    get: (id) => { const e = m.get(id); return e ? { ok: true, ...e } : { ok: false, reason: 'not-found' } },
    list: () => [...m].map(([id, { label }]) => ({ id, label })),
  }
}
