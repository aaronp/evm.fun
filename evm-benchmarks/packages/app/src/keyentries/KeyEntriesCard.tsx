import { useEffect, useState } from 'react'
import type { Address } from 'viem'
import { PREDATES, type KeyEntryView, type Workspace } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import type { AppViewProps } from '../apps/kinds'
import { alert, card, h3, muted, small, useRun } from '../identity/IdentityCard'
import { cancelled, readError, useApp } from '../state'
import { Table } from '../keygroups/Table'
import { FONT, S, short } from '../theme'
import { SignWith, chosen, type WalletOption } from '../wallets/SignWith'
import { EditKeyModal, RegisterKeyModal } from './RegisterKeyModal'
import { entryRows, keyEntryError, type EntryRow } from './view'

/**
 * Chain `chain`'s Key entries (`entries`: undefined while read): Key, Name, Algorithm, Wallet, Added, In key groups, with
 * Register key, Edit and Remove signed through the wallet chosen in Sign with (`signers`). `setup`: the chain's bootstrap
 * (`chainSetup`); `missing` offers Set up this chain when `canSetup`, `old` shows why there's nothing to show. Each change
 * rejects with the error.
 */
export function KeyEntriesCard(p: {
  chain: string; setup?: 'ready' | 'missing' | 'old'; canSetup?: boolean; entries?: KeyEntryView[]; error?: string
  wallets: WalletOption[]; signers?: WalletOption[]; onKeys(wallet: string): Promise<KeyInfo[]>; onSetup(): Promise<void>
  onRegister(raw: string, name: string, wallet: string, signWith?: string): Promise<void>
  onEdit(key: Address, name: string, wallet: string, signWith?: string): Promise<void>; onRemove(key: Address, signWith?: string): Promise<void>
}) {
  const [by, setBy] = useState<string>()
  const [open, setOpen] = useState<'register' | KeyEntryView>()
  const { busy, error, run } = useRun(keyEntryError)
  const signers = p.signers ?? []
  const signWith = chosen(signers, by)
  const label = (id: string) => p.wallets.find((w) => w.id === id)?.label ?? id
  const entry = (k: Address) => p.entries!.find((e) => e.key === k)!
  const done = () => setOpen(undefined)
  return (
    <section aria-label="Key entries" style={card}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {h3('Key entries')}
          {muted('The keys this chain knows: their names, algorithms and the wallets that hold them.')}
        </div>
        {p.setup === 'ready' && <SignWith options={signers} value={signWith} onChange={setBy} />}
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
                action={p.setup === 'ready' ? { label: 'Register key', onClick: () => setOpen('register') } : undefined} columns={[
                { title: 'Key', cell: (r) => <span title={r.key} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.key)}</span> },
                { title: 'Name', cell: (r) => <span style={{ fontWeight: 600 }}>{r.name}</span> },
                { title: 'Algorithm', cell: (r) => r.algorithm },
                { title: 'Wallet', cell: (r) => r.wallet },
                { title: 'Added', cell: (r) => r.added },
                { title: 'In key groups', cell: (r) => r.groups },
                ...(p.setup === 'ready' ? [{ title: '', cell: (r: EntryRow) => <span style={{ display: 'flex', gap: 8 }}>
                  <button type="button" disabled={busy} onClick={() => setOpen(entry(r.key))} aria-label={`Edit ${r.name}`} className="hov" style={small(!busy)}>Edit</button>
                  <button type="button" disabled={busy} onClick={() => run(() => p.onRemove(r.key, signWith))} aria-label={`Remove ${r.name}`} className="hov" style={small(!busy)}>Remove</button>
                </span> }] : []),
              ]} />
            )}
          </>}
      {alert(error)}
      {open === 'register' && p.entries && <RegisterKeyModal chain={p.chain} entries={p.entries} wallets={p.wallets} onKeys={p.onKeys} onClose={done}
        onRegister={(raw, name, wallet) => p.onRegister(raw, name, wallet, signWith).then(done)} />}
      {open && open !== 'register' && <EditKeyModal entry={open} wallets={p.wallets} onClose={done}
        onSave={(key, name, wallet) => p.onEdit(key, name, wallet, signWith).then(done)} />}
    </section>
  )
}

/**
 * The Key entries app (the `key-entries` kind's View): `c` is the chain's `keys`. Reads the chain's bootstrap, its entries,
 * the wallets that may sign for `c` and whether I may set it up, then shows KeyEntriesCard; each change re-reads.
 */
export function KeyEntriesView({ ws, chain, c, refresh }: AppViewProps) {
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
  const change = (by: string | undefined, fn: (w: Workspace) => Promise<void>) => { s.prime(by); return fn(ws).then(() => setN((x) => x + 1)) }
  const keysOf = (id: string) => { s.prime(id); const f = s.wallets.get(id); return f.ok ? f.wallet.keys() : Promise.resolve([]) }
  return <KeyEntriesCard chain={chain.name} setup={got.setup} canSetup={got.can} entries={got.list} error={got.error}
    wallets={s.wallets.list()} signers={got.signers} onKeys={keysOf}
    onSetup={() => change(undefined, (w) => w.setupChain(chain.id)).then(refresh)}
    onRegister={(raw, name, wallet, by) => change(by, (w) => w.registerKey(chain.id, raw, name, wallet, by))}
    onEdit={(key, name, wallet, by) => change(by, (w) => w.updateKeyEntry(chain.id, key, name, wallet, by))}
    onRemove={(key, by) => change(by, (w) => w.removeKeyEntry(chain.id, key, by))} />
}
