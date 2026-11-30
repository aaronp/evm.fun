import { useEffect, useState, type ReactNode } from 'react'
import type { Address } from 'viem'
import { PREDATES, type KeyGroupView as Group, type KeyView } from '@evmb/workspace'
import type { AppViewProps } from '../apps/kinds'
import { ChainKeysCard, alert, muted } from '../identity/IdentityCard'
import { keyActions, losesAccess } from '../identity/view'
import { cancelled, readError, useApp } from '../state'
import type { WalletOption } from '../wallets/SignWith'

/**
 * The Key group app (the `key-group` kind's View): `c` is the group's contract. Reads its members and the wallets that may
 * sign for it, then shows ChainKeysCard (no Remove group: Uninstall covers it); each change re-reads and refreshes the grid.
 */
export function KeyGroupView({ ws, chain, c, refresh, rereadAccess }: AppViewProps) {
  const s = useApp()
  const [n, setN] = useState(0)
  const [got, setGot] = useState<{ group?: Group; error?: string; signers?: WalletOption[] }>({})
  useEffect(() => {
    let live = true
    ws.keyGroups(chain.id).then((gs) => {
      const group = gs.find((g) => g.address.toLowerCase() === c.address.toLowerCase())
      if (live) setGot((x) => ({ ...x, group, error: group ? undefined : 'This key group isn’t listed on the chain.' }))
    }).catch((e) => { if (live && !cancelled(e)) setGot((x) => ({ ...x, error: readError(e, chain.name) })) })
    ws.signers(chain.id, c.address).catch(() => []).then((signers) => { if (live) setGot((x) => ({ ...x, signers })) })
    return () => { live = false }
  }, [ws, chain.id, c.address, n, s.signins])
  const act = keyActions(chain.id, async (fn) => { const r = await fn(ws); setN((x) => x + 1); refresh(); return r }, s.prime)
  const keysOf = (id: string) => { s.prime(id); const f = s.wallets.get(id); return f.ok ? f.wallet.keys() : Promise.resolve([]) }
  const shown = (k: KeyView) => (k.registered === false ? '—' : k.walletId || ws.walletOf(k))
  const label = (k: KeyView) => { const id = shown(k); return s.wallets.list().find((w) => w.id === id)?.label ?? id }
  return <KeyGroupBody group={got.group} error={got.error}>{got.group && <ChainKeysCard key={got.group.address} chain={chain.name} group={got.group} me={s.me} walletLabel={label}
    signers={got.signers} wallets={s.wallets.list()} onKeys={keysOf}
    onAdd={(raw, name, kw, by) => act.add(raw, name, kw, by, c.address as Address)}
    onRemove={async (key, by) => {
      await act.remove(key, by, c.address as Address)
      // this device's own key leaving `me`: the chain's access changes (as the chain page's Remove does)
      if (losesAccess(key, s.me, c.address, c.name === 'me' ? c.address : undefined)) await rereadAccess?.()
    }} />}</KeyGroupBody>
}

/** The view's states: PREDATES muted, a read error above the members (kept while a re-read fails), Reading… until the group is read. */
export function KeyGroupBody({ group, error, children }: { group?: Group; error?: string; children: ReactNode }) {
  if (error === PREDATES) return muted(PREDATES)
  if (!group) return error ? alert(error) : muted('Reading…')
  return <>{error && alert(error)}{children}</>
}
