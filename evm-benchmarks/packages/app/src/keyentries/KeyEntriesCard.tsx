import { useEffect, useRef, useState } from 'react'
import { isAddress, type Address } from 'viem'
import { PREDATES, SignInNeeded, type ContractView, type KeyEntryView, type KeyView, type Workspace } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import { labelOf } from '../apps/group'
import type { AppViewProps } from '../apps/kinds'
import { alert, card, h3, muted, small, useRun } from '../identity/IdentityCard'
import { stillSel } from '../shell/guards'
import { cancelled, readError, useApp } from '../state'
import { KeyDrawer } from '../keygroups/KeyDrawer'
import { WalletLink } from '../shell/NavLink'
import { Table } from '../keygroups/Table'
import { FONT, S, link, short } from '../theme'
import { THIS_BROWSER } from '../wallets/wallets'
import { SignWith, chosen, type WalletOption } from '../wallets/SignWith'
import { EditKeyModal, RegisterKeyModal } from './RegisterKeyModal'
import { entryRows, keyEntryError } from './view'

/**
 * Chain `chain`'s Key entries (`entries`: undefined while read): Key, Name, Algorithm, Wallet, Added, In key groups, with a ＋
 * `Register key` (disabled: `Sign in to add` while `signedOut`, or `Only admins can change key entries.` when `signers` is read
 * and none may write); a row opens its KeyDrawer (`sel`, the address, lowercase;
 * `onSel` opens and closes it; its groups, by label from `installed`, open by alias with `onOpenGroup`) with Edit and Remove, signed through the wallet
 * chosen in Sign with (`signers`); removing the open entry closes it. A `sel` (an address) with no entry opens a drawer with
 * Register (the form prefilled with it, under `holder` when known), disabled with why as the ＋ is. `setup`: the chain's bootstrap (`chainSetup`);
 * `missing` offers Set up this chain when `canSetup`, `old` shows why there's nothing to show. Each change rejects with the error.
 */
export function KeyEntriesCard(p: {
  chain: string; setup?: 'ready' | 'missing' | 'old'; canSetup?: boolean; entries?: KeyEntryView[]; error?: string; signedOut?: boolean
  wallets: WalletOption[]; signers?: WalletOption[]; signersError?: string; onKeys(wallet: string): Promise<KeyInfo[]>; onSetup(): Promise<void>
  onRegister(raw: string, name: string, wallet: string, signWith?: string): Promise<void>
  onEdit(key: Address, name: string, wallet: string, signWith?: string): Promise<void>; onRemove(key: Address, signWith?: string): Promise<void>
  sel?: string; onSel?(sel?: string, replace?: boolean, ifSel?: string): void; onOpenGroup?(alias: string): void; holder?: string; installed?: ContractView[]
}) {
  const [by, setBy] = useState<string>()
  const [registering, setRegistering] = useState<{ key?: Address; wallet?: string }>() // open: {} (＋) or prefilled
  const { busy, error, run } = useRun(keyEntryError)
  const signers = p.signers ?? []
  const signWith = chosen(signers, by)
  const label = (id: string) => p.wallets.find((w) => w.id === id)?.label ?? id
  const ready = p.setup === 'ready'
  const picked = p.sel ? p.entries?.find((e) => e.key.toLowerCase() === p.sel) : undefined
  const unregistered = ready && p.entries && !picked && p.sel && isAddress(p.sel, { strict: false }) ? p.sel as Address : undefined
  // why I can't register (plan 44): signed out, or no wallet may write; signers unread: none, so the ＋ is absent
  const refusal = signers.length ? undefined : p.signedOut ? 'Sign in to add' : p.signers ? 'Only admins can change key entries.' : undefined
  const selRef = useRef(p.sel); selRef.current = p.sel
  const select = (sel?: string, replace?: boolean, ifSel?: string) => { if (!ifSel || stillSel(selRef.current, ifSel)) p.onSel?.(sel, replace) }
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
                add={!ready || !(signers.length || refusal) ? undefined : { label: 'Register key', onClick: () => setRegistering({}), disabled: refusal }}
                onSelect={(r) => select(r.key.toLowerCase())} selected={(r) => r.key === picked?.key} columns={[
                { title: 'Key', cell: (r) => <span title={r.key} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.key)}</span> },
                { title: 'Name', cell: (r) => <span style={{ fontWeight: 600 }}>{r.name}</span> },
                { title: 'Algorithm', cell: (r) => r.algorithm },
                { title: 'Wallet', cell: (r) => { const w = p.entries!.find((e) => e.key === r.key)?.walletId
                  return w && p.wallets.some((x) => x.id === w) ? <WalletLink id={w}>{r.wallet}</WalletLink> : r.wallet } },
                { title: 'Added', cell: (r) => r.added },
                { title: 'In key groups', cell: (r) => { const gs = p.entries!.find((e) => e.key === r.key)?.groups ?? []
                  return gs.length && p.onOpenGroup ? <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{gs.map((g) =>
                    <button key={g} type="button" onClick={() => p.onOpenGroup!(g)} style={link}>{labelOf(p.installed ?? [], g)}</button>)}</span> : r.groups } },
              ]} />
            )}
          </>}
      {ready && p.signersError && alert(p.signersError)}
      {alert(error)}
      {picked && <EntryDetail key={picked.key} entry={picked} installed={p.installed} wallet={picked.walletId ? label(picked.walletId) : '—'} wallets={p.wallets} canChange={ready}
        onEdit={(name, wallet) => p.onEdit(picked.key, name, wallet, signWith)} onRemove={() => p.onRemove(picked.key, signWith)}
        onSel={select} onOpenGroup={(a) => p.onOpenGroup?.(a)} />}
      {unregistered && <KeyDrawer key={unregistered} entry={{ key: unregistered, name: '', algorithm: '', signingUrl: '', walletId: '', addedAt: 0, registered: false } satisfies KeyView}
        wallet={p.holder ? label(p.holder) : '—'} walletId={p.holder} groups={[]} onOpenGroup={(a) => p.onOpenGroup?.(a)} onClose={() => select(undefined)} actions={
          <button type="button" disabled={!signers.length} title={refusal} onClick={() => setRegistering({ key: unregistered, wallet: p.holder })} className="hov" style={small(!!signers.length)}>Register</button>} />}
      {registering && p.entries && <RegisterKeyModal chain={p.chain} entries={p.entries} wallets={p.wallets} onKeys={p.onKeys} onClose={() => setRegistering(undefined)}
        prefill={registering.key && { key: registering.key, wallet: registering.wallet }} onRegister={(raw, name, wallet) => p.onRegister(raw, name, wallet, signWith).then(() => setRegistering(undefined))} />}
    </section>
  )
}

/**
 * Entry `entry`'s KeyDrawer with Edit (the pencil by the name: a dialog) and Remove when `canChange`; its wallet links to its page when on this device; keyed by the entry, so its dialog never
 * outlives it. `dialog`: the one open at first. Removing it closes the drawer (replace: Back shouldn't reopen it).
 */
export function EntryDetail(p: {
  entry: KeyEntryView; installed?: ContractView[]; wallet: string; wallets: WalletOption[]; canChange: boolean; dialog?: 'edit'
  onEdit(name: string, wallet: string): Promise<void>; onRemove(): Promise<void>; onSel(sel?: string, replace?: boolean, ifSel?: string): void; onOpenGroup(alias: string): void
}) {
  const [dialog, setDialog] = useState(p.dialog)
  const { busy, error, run } = useRun(keyEntryError)
  const done = () => setDialog(undefined)
  return <>
    <KeyDrawer entry={p.entry} wallet={p.wallet} groups={p.entry.groups.map((alias) => ({ name: labelOf(p.installed ?? [], alias), alias }))}
      walletId={p.wallets.some((w) => w.id === p.entry.walletId) ? p.entry.walletId : undefined}
      onEditName={p.canChange && !busy ? () => setDialog('edit') : undefined}
      onOpenGroup={p.onOpenGroup} onClose={() => p.onSel(undefined)} actions={p.canChange && <>
        <button type="button" disabled={busy} onClick={() => run(p.onRemove, () => p.onSel(undefined, true, p.entry.key))} className="hov" style={small(!busy)}>Remove</button>
        {alert(error)}
      </>} />
    {dialog === 'edit' && <EditKeyModal entry={p.entry} wallets={p.wallets} onClose={done}
      onSave={(_, name, wallet) => p.onEdit(name, wallet).then(done)} />}
  </>
}

/**
 * The Key entries app (the `key-entries` kind's View): `c` is the chain's `keys`. Reads the chain's bootstrap, its entries,
 * the wallets that may sign for `c` and whether I may set it up, then shows KeyEntriesCard; each change re-reads. `sel`: the
 * open key (from the URL): an entry, or a key to register (held here: under This browser); dropped if it isn't an address.
 */
export function KeyEntriesView({ ws, chain, c, installed, open, refresh, sel, onSel }: AppViewProps) {
  const s = useApp()
  const [n, setN] = useState(0)
  const [got, setGot] = useState<{ setup?: 'ready' | 'missing' | 'old'; list?: KeyEntryView[]; error?: string; signers?: WalletOption[]; signersError?: string; can?: boolean }>({})
  useEffect(() => {
    let live = true
    const set = (o: typeof got) => { if (live) setGot((x) => ({ ...x, ...o })) }
    ws.chainSetup(chain.id).then(async (setup) => {
      set({ setup, error: undefined })
      if (setup !== 'old') set({ list: await ws.keyEntries(chain.id) })
    }).catch((e) => { if (!cancelled(e)) set({ error: readError(e, chain.name) }) })
    // a failed read leaves signers unread (no Register key, no false refusal) and says why; signed out: Sign in to add
    ws.signers(chain.id, c.address).then((signers) => set({ signers, signersError: undefined }),
      (e) => { if (!cancelled(e) && !(e instanceof SignInNeeded)) set({ signersError: readError(e, chain.name) }) })
    ws.canInstall(chain.id).then((can) => set({ can }), () => set({ can: false }))
    return () => { live = false }
  }, [ws, chain.id, c.address, n, s.signins])
  // a sel that isn't an address closes, replacing the URL entry (one with no entry offers Register)
  useEffect(() => { if (sel && !isAddress(sel, { strict: false })) onSel?.(undefined, true) }, [sel])
  const change = (by: string | undefined, fn: (w: Workspace) => Promise<void>) => { s.prime(by); return fn(ws).then(() => setN((x) => x + 1)) }
  const keysOf = (id: string) => { s.prime(id); const f = s.wallets.get(id); return f.ok ? f.wallet.keys() : Promise.resolve([]) }
  return <KeyEntriesCard chain={chain.name} setup={got.setup} canSetup={got.can} entries={got.list} error={got.error} signedOut={!s.signedIn}
    sel={sel} onSel={onSel} onOpenGroup={open} installed={installed} holder={sel && s.held.some((a) => a.toLowerCase() === sel) ? THIS_BROWSER : undefined} wallets={s.wallets.list()} signers={got.signers} signersError={got.signersError} onKeys={keysOf}
    onSetup={() => change(undefined, (w) => w.setupChain(chain.id)).then(refresh)}
    onRegister={(raw, name, wallet, by) => change(by, (w) => w.registerKey(chain.id, raw, name, wallet, by))}
    onEdit={(key, name, wallet, by) => change(by, (w) => w.updateKeyEntry(chain.id, key, name, wallet, by))}
    onRemove={(key, by) => change(by, (w) => w.removeKeyEntry(chain.id, key, by))} />
}
