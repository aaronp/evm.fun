import { useEffect, useState } from 'react'
import type { Address } from 'viem'
import { PREDATES, type KeyEntryView, type Workspace } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import type { AppViewProps } from '../apps/kinds'
import { alert, card, h3, muted, small, useRun } from '../identity/IdentityCard'
import { cancelled, readError, useApp } from '../state'
import { KeyDrawer } from '../keygroups/KeyDrawer'
import { Table } from '../keygroups/Table'
import { FONT, S, short } from '../theme'
import { SignWith, chosen, type WalletOption } from '../wallets/SignWith'
import { EditKeyModal, RegisterKeyModal } from './RegisterKeyModal'
import { entryRows, keyEntryError } from './view'

/**
 * Chain `chain`'s Key entries (`entries`: undefined while read): Key, Name, Algorithm, Wallet, Added, In key groups, with a ＋
 * `Register key` (disabled `Sign in to add` while `signedOut`); a row opens its KeyDrawer (`sel`, the address, lowercase;
 * `onSel` opens and closes it; its groups open by alias with `onOpenGroup`) with Edit and Remove, signed through the wallet
 * chosen in Sign with (`signers`); removing the open entry closes it. `setup`: the chain's bootstrap (`chainSetup`);
 * `missing` offers Set up this chain when `canSetup`, `old` shows why there's nothing to show. Each change rejects with the error.
 */
export function KeyEntriesCard(p: {
  chain: string; setup?: 'ready' | 'missing' | 'old'; canSetup?: boolean; entries?: KeyEntryView[]; error?: string; signedOut?: boolean
  wallets: WalletOption[]; signers?: WalletOption[]; onKeys(wallet: string): Promise<KeyInfo[]>; onSetup(): Promise<void>
  onRegister(raw: string, name: string, wallet: string, signWith?: string): Promise<void>
  onEdit(key: Address, name: string, wallet: string, signWith?: string): Promise<void>; onRemove(key: Address, signWith?: string): Promise<void>
  sel?: string; onSel?(sel?: string, replace?: boolean): void; onOpenGroup?(alias: string): void
}) {
  const [by, setBy] = useState<string>()
  const [open, setOpen] = useState<'register' | 'edit'>()
  const { busy, error, run } = useRun(keyEntryError)
  const signers = p.signers ?? []
  const signWith = chosen(signers, by)
  const label = (id: string) => p.wallets.find((w) => w.id === id)?.label ?? id
  const ready = p.setup === 'ready'
  const picked = p.sel ? p.entries?.find((e) => e.key.toLowerCase() === p.sel) : undefined
  const done = () => setOpen(undefined)
  const select = (sel?: string, replace?: boolean) => p.onSel?.(sel, replace)
  return (
    <section aria-label="Key entries" style={card}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {h3('Key entries')}
          {muted('The keys this chain knows: their names, algorithms and the wallets that hold them.')}
        </div>
        {ready && <SignWith options={signers} value={signWith} onChange={setBy} />}
      </div>
      {p.error ? alert(p.error)
        : !p.setup ? muted('Reading…')
        : p.setup === 'old' ? muted(PREDATES)
        : <>
            {p.setup === 'missing' && p.canSetup && <div>
              <button type="button" disabled={busy} aria-busy={busy} onClick={() => run(p.onSetup)} style={S.primary(!busy)}>Set up this chain</button>
            </div>}
            {!p.entries ? muted('Reading…') : (
              <Table rows={entryRows(p.entries, label)} empty="No key entries yet."
                add={ready ? { label: 'Register key', onClick: () => setOpen('register'), disabled: p.signedOut ? 'Sign in to add' : undefined } : undefined}
                onSelect={(r) => select(r.key.toLowerCase())} selected={(r) => r.key === picked?.key} columns={[
                { title: 'Key', cell: (r) => <span title={r.key} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.key)}</span> },
                { title: 'Name', cell: (r) => <span style={{ fontWeight: 600 }}>{r.name}</span> },
                { title: 'Algorithm', cell: (r) => r.algorithm },
                { title: 'Wallet', cell: (r) => r.wallet },
                { title: 'Added', cell: (r) => r.added },
                { title: 'In key groups', cell: (r) => r.groups },
              ]} />
            )}
          </>}
      {!picked && alert(error)}
      {picked && <KeyDrawer entry={picked} wallet={picked.walletId ? label(picked.walletId) : '—'} groups={picked.groups.map((name) => ({ name, alias: name }))}
        onOpenGroup={(a) => p.onOpenGroup?.(a)} onClose={() => select(undefined)} actions={ready && <>
          <button type="button" disabled={busy} onClick={() => setOpen('edit')} className="hov" style={small(!busy)}>Edit</button>
          {/* Review Focus 2: the removed entry's drawer closes (replace: Back shouldn't reopen it) */}
          <button type="button" disabled={busy} onClick={() => run(() => p.onRemove(picked.key, signWith), () => select(undefined, true))} className="hov" style={small(!busy)}>Remove</button>
          {alert(error)}
        </>} />}
      {open === 'register' && p.entries && <RegisterKeyModal chain={p.chain} entries={p.entries} wallets={p.wallets} onKeys={p.onKeys} onClose={done}
        onRegister={(raw, name, wallet) => p.onRegister(raw, name, wallet, signWith).then(done)} />}
      {open === 'edit' && picked && <EditKeyModal entry={picked} wallets={p.wallets} onClose={done}
        onSave={(key, name, wallet) => p.onEdit(key, name, wallet, signWith).then(done)} />}
    </section>
  )
}

/**
 * The Key entries app (the `key-entries` kind's View): `c` is the chain's `keys`. Reads the chain's bootstrap, its entries,
 * the wallets that may sign for `c` and whether I may set it up, then shows KeyEntriesCard; each change re-reads. `sel`: the
 * open entry (from the URL), dropped once the entries are read if it isn't one.
 */
export function KeyEntriesView({ ws, chain, c, open, refresh, sel, onSel }: AppViewProps) {
  const s = useApp()
  const [n, setN] = useState(0)
  const [got, setGot] = useState<{ setup?: 'ready' | 'missing' | 'old'; list?: KeyEntryView[]; error?: string; signers?: WalletOption[]; can?: boolean }>({})
  useEffect(() => {
    let live = true
    const set = (o: typeof got) => { if (live) setGot((x) => ({ ...x, ...o })) }
    ws.chainSetup(chain.id).then(async (setup) => {
      set({ setup, error: undefined })
      if (setup !== 'old') set({ list: await ws.keyEntries(chain.id) })
    }).catch((e) => { if (!cancelled(e)) set({ error: readError(e, chain.name) }) })
    ws.signers(chain.id, c.address).catch(() => []).then((signers) => set({ signers }))
    ws.canInstall(chain.id).then((can) => set({ can }), () => set({ can: false }))
    return () => { live = false }
  }, [ws, chain.id, c.address, n, s.signins])
  // Review Focus 1: a selected key with no entry (any more) closes, replacing the URL entry
  useEffect(() => { if (got.list && sel && !got.list.some((e) => e.key.toLowerCase() === sel)) onSel?.(undefined, true) }, [got.list, sel])
  const change = (by: string | undefined, fn: (w: Workspace) => Promise<void>) => { s.prime(by); return fn(ws).then(() => setN((x) => x + 1)) }
  const keysOf = (id: string) => { s.prime(id); const f = s.wallets.get(id); return f.ok ? f.wallet.keys() : Promise.resolve([]) }
  return <KeyEntriesCard chain={chain.name} setup={got.setup} canSetup={got.can} entries={got.list} error={got.error} signedOut={!s.signedIn}
    sel={sel} onSel={onSel} onOpenGroup={open} wallets={s.wallets.list()} signers={got.signers} onKeys={keysOf}
    onSetup={() => change(undefined, (w) => w.setupChain(chain.id)).then(refresh)}
    onRegister={(raw, name, wallet, by) => change(by, (w) => w.registerKey(chain.id, raw, name, wallet, by))}
    onEdit={(key, name, wallet, by) => change(by, (w) => w.updateKeyEntry(chain.id, key, name, wallet, by))}
    onRemove={(key, by) => change(by, (w) => w.removeKeyEntry(chain.id, key, by))} />
}
