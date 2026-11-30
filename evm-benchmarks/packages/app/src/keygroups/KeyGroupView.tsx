import { useEffect, useState } from 'react'
import type { Address } from 'viem'
import { PREDATES, type KeyGroupView as Group, type KeyView } from '@evmb/workspace'
import type { AppViewProps } from '../apps/kinds'
import { ChainKeysCard, alert, muted } from '../identity/IdentityCard'
import { keyActions } from '../identity/view'
import { cancelled, readError, useApp } from '../state'
import type { WalletOption } from '../wallets/SignWith'

/**
 * The Key group app (the `key-group` kind's View): `c` is the group's contract. Reads its members and the wallets that may
 * sign for it, then shows ChainKeysCard (no Remove group: Uninstall covers it); each change re-reads and refreshes the grid.
 */
export function KeyGroupView({ ws, chain, c, refresh }: AppViewProps) {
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
  if (got.error === PREDATES) return muted(PREDATES)
  if (!got.group) return got.error ? alert(got.error) : muted('Reading…')
  return <ChainKeysCard key={got.group.address} chain={chain.name} group={got.group} me={s.me} walletLabel={label}
    signers={got.signers} wallets={s.wallets.list()} onKeys={keysOf}
    onAdd={(raw, name, kw, by) => act.add(raw, name, kw, by, c.address as Address)}
    onRemove={(key, by) => act.remove(key, by, c.address as Address)} />
}
