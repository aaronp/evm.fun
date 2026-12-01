import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Address } from 'viem'
import { PREDATES, SignInNeeded, absent, type ContractView, type ControlView, type KeyEntryView, type KeyGroupView as Group, type KeyView } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import { labelOf } from '../apps/group'
import type { AppViewProps } from '../apps/kinds'
import { AddKeyForm, addKeyError, alert, card, muted, ownKeyConfirm, small, useKeyPicker, useRun } from '../identity/IdentityCard'
import { keyActions, losesAccess } from '../identity/view'
import { EditKeyModal } from '../keyentries/RegisterKeyModal'
import { formatNav } from '../nav'
import { stillSel } from '../shell/guards'
import { Modal } from '../shell/Modal'
import { WalletLink } from '../shell/NavLink'
import { cancelled, readError, useApp } from '../state'
import { C, FONT, addedOn, link, short } from '../theme'
import { SignWith, chosen, type WalletOption } from '../wallets/SignWith'
import { KeyDrawer } from './KeyDrawer'
import { Table } from './Table'
import { keyGroupError } from './view'

const same = (a: string, b?: string) => a.toLowerCase() === b?.toLowerCase()
/** Key entries' alias (its single's app) */
const KEYS = 'keys'
const chip = { marginLeft: 8, padding: '2px 7px', borderRadius: 6, background: '#ECFDF3', color: '#067647', fontSize: 11, fontWeight: 600 } as const

/**
 * The Key group app (the `key-group` kind's View): `c` is the group's contract. Reads its members, the chain's Key entries
 * (public keys, other groups, Edit name), the wallets that may sign for the group and for Key entries, then shows
 * KeyGroupMembers (no Remove group: Uninstall covers it) and the group's Controls; each change re-reads and refreshes the grid.
 * `sel` (from the URL) names the open key; one no longer in the group is dropped once the group is read. Edit entry opens Key entries on that key.
 */
export function KeyGroupView({ ws, chain, c, installed, open, refresh, rereadAccess, sel, onSel }: AppViewProps) {
  const s = useApp()
  const selRef = useRef(sel); selRef.current = sel
  const [n, setN] = useState(0)
  const [got, setGot] = useState<{ group?: Group; error?: string; signers?: WalletOption[]; signersError?: string; entries?: KeyEntryView[]; entrySigners?: WalletOption[]
    controls?: ControlView[]; controlsError?: string }>({})
  useEffect(() => {
    let live = true
    const set = (o: typeof got) => { if (live) setGot((x) => ({ ...x, ...o })) }
    ws.keyGroups(chain.id).then((gs) => {
      const group = gs.find((g) => same(g.address, c.address))
      set({ group, error: group ? undefined : 'This key group isn’t listed on the chain.' })
    }).catch((e) => { if (!cancelled(e)) set({ error: readError(e, chain.name) }) })
    // a failed read leaves signers unread (no Add key, no false refusal) and says why; signed out: Sign in to add
    ws.signers(chain.id, c.address).then((signers) => set({ signers, signersError: undefined }),
      (e) => { if (!cancelled(e) && !(e instanceof SignInNeeded)) set({ signersError: readError(e, chain.name) }) })
    ws.keyEntries(chain.id).then((entries) => set({ entries }), () => set({ entries: [] }))
    ws.controls(chain.id, c.address).then((controls) => set({ controls, controlsError: undefined }),
      (e) => { if (!cancelled(e)) set({ controlsError: controlsError(e, chain.name) }) })
    // Edit name: the wallets that may write Key entries (none without them)
    ws.contracts(chain.id).then((cs) => {
      const keys = cs.find((x) => x.name === 'keys')
      return keys ? ws.signers(chain.id, keys.address) : []
    }).catch(() => []).then((entrySigners) => set({ entrySigners }))
    return () => { live = false }
  }, [ws, chain.id, c.address, n, s.signins])
  // Review Focus 1: a selected key that isn't a member (any more) closes, replacing the URL entry
  useEffect(() => { if (got.group && sel && !got.group.keys.some((k) => same(k.key, sel))) onSel?.(undefined, true) }, [got.group, sel])
  const act = keyActions(chain.id, async (fn) => { const r = await fn(ws); setN((x) => x + 1); refresh(); return r }, s.prime)
  const keysOf = (id: string) => { s.prime(id); const f = s.wallets.get(id); return f.ok ? f.wallet.keys() : Promise.resolve([]) }
  const shown = (k: KeyView) => (k.registered === false ? '—' : k.walletId || ws.walletOf(k))
  const label = (k: KeyView) => { const id = shown(k); return s.wallets.list().find((w) => w.id === id)?.label ?? id }
  return <KeyGroupBody group={got.group} error={got.error ?? (got.group && got.signersError)}>{got.group && <><KeyGroupMembers key={got.group.address} chain={chain.name} chainId={chain.id} group={got.group} entries={got.entries}
    installed={installed} me={s.me} walletLabel={label} walletId={(k) => { const id = shown(k); return s.wallets.list().some((w) => w.id === id) ? id : undefined }} signers={got.signers} signedOut={!s.signedIn} wallets={s.wallets.list()} onKeys={keysOf}
    canEditName={!!got.entrySigners?.length} sel={sel} onSel={(x, replace, ifSel) => { if (!ifSel || stillSel(selRef.current, ifSel)) onSel?.(x, replace) }} onOpenGroup={open}
    onEditEntry={(key) => open(KEYS, key)}
    onAdd={(raw, name, kw, by) => act.add(raw, name, kw, by, c.address as Address)}
    onEdit={async (key, name, wallet, by) => {
      const w = chosen(got.entrySigners ?? [], by)
      s.prime(w)
      await ws.updateKeyEntry(chain.id, key, name, wallet, w)
      setN((x) => x + 1)
    }}
    onRemove={async (key, by) => {
      await act.remove(key, by, c.address as Address)
      // this device's own key leaving `me`: the chain's access changes (as the chain page's Remove does)
      if (losesAccess(key, s.me, c.address, c.name === 'me' ? c.address : undefined)) await rereadAccess?.()
    }} /><Controls rows={got.controls} error={got.controlsError} installed={installed} onOpen={open} /></>}</KeyGroupBody>
}

/** The view's states: PREDATES muted, a read error above the members (kept while a re-read fails), Reading… until the group is read. */
export function KeyGroupBody({ group, error, children }: { group?: Group; error?: string; children: ReactNode }) {
  if (error === PREDATES) return muted(PREDATES)
  if (!group) return error ? alert(error) : muted('Reading…')
  return <>{error && alert(error)}{children}</>
}

/** Controls on a chain whose Policy has no `rulesFor` (before plan 49) */
export const CONTROLS_PREDATE = 'This chain’s policy predates key group links; create a new chain.'
/** A Controls read's error as shown: a missing `rulesFor` (a revert, on any chain) as CONTROLS_PREDATE, else `readError`. */
export const controlsError = (e: unknown, chain: string) => (absent(e) ? CONTROLS_PREDATE : readError(e, chain))

/**
 * What the group controls (`rows`: its Policy rules, undefined while read): each contract by its label (from `installed`), a link to its app
 * (`all contracts` for the chain-wide rule; an unlisted contract by its short address), then the action.
 */
export function Controls(p: { rows?: ControlView[]; error?: string; installed?: ContractView[]; onOpen(alias: string): void }) {
  return (
    <section aria-label="Controls" style={{ ...card, padding: 20, gap: 12 }}>
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Controls</h3>
      {p.error === CONTROLS_PREDATE ? muted(p.error) : p.error ? alert(p.error) : !p.rows ? muted('Reading…') : !p.rows.length ? muted('This group doesn’t control any contracts.') : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14 }}>
          {p.rows.map((r) => <li key={`${r.target}/${r.action}`}>
            {r.alias === 'all contracts' ? r.alias : r.alias ? <button type="button" onClick={() => p.onOpen(r.alias!)} style={link}>{labelOf(p.installed ?? [], r.alias)}</button>
              : <span title={r.target} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.target)}</span>} · {r.label}
          </li>)}
        </ul>
      )}
    </section>
  )
}

/** `Edit entry` (or `children`): a link to Key entries on chain `chainId` with `key` selected; a plain click opens it in place (`onGo`). */
function EditEntry(p: { chainId: string; k: Address; onGo(sel: string): void; children?: ReactNode }) {
  const sel = p.k.toLowerCase()
  return <a href={formatNav({ s: 'contracts', on: p.chainId, app: KEYS, sel }, '')} style={{ ...link, fontSize: 13, textDecoration: 'none' }}
    onClick={(e) => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); p.onGo(sel) }}>{p.children ?? 'Edit entry'}</a>
}

/** Add key in a dialog: AddKeyForm's fields (a wallet's keys read on open), keys already in `onChain` left out. `onAdd` rejects with the error. */
function AddKeyModal(p: { group: string; wallets: WalletOption[]; onKeys(wallet: string): Promise<KeyInfo[]>; onChain: { key: Address }[]; onAdd(raw: string, name: string, wallet: string): Promise<void>; onClose(): void }) {
  const { busy, error, setError, run } = useRun((e) => addKeyError(e, keyGroupError))
  const k = useKeyPicker(p.wallets, p.onKeys, p.onChain, () => setError(''))
  const ok = !busy && k.wallet !== undefined && k.name !== '' && k.raw !== ''
  const add = () => run(() => p.onAdd(k.raw, k.name, k.wallet!), p.onClose)
  return (
    <Modal title="Add key" intro={`Add a key to ${p.group}: its name, the wallet that holds it, and the key.`} error={error}
      confirmLabel="Add key" canConfirm={ok} canClose={!busy} onConfirm={add} onClose={p.onClose}>
      <AddKeyForm bare {...k.fields} canAdd={ok} onAdd={add} />
    </Modal>
  )
}

/**
 * Key group `group`'s members on chain `chain`: a table (Name, Key, Wallet, Added; an unregistered name muted) with a ＋
 * `Add key` (when one of `signers`, the wallets holding a member key, may sign; else disabled: `Sign in to add` while `signedOut`,
 * or `Only members of <group> can change it.` once `signers` is read), changes signed through the wallet
 * chosen in Sign with. A row opens its MemberDetail (`sel`, the address, lowercase; `onSel` opens and closes it), keyed by
 * the key so its dialogs never outlive it; each row and the drawer link `Edit entry` (`onEditEntry`: Key entries on that key, lowercase).
 * Each change rejects with the message to show.
 */
export function KeyGroupMembers(p: {
  chain: string; chainId: string; group: Group; entries?: KeyEntryView[]; /** the chain's contracts (labels) */ installed?: ContractView[]; me?: Address; walletLabel(k: KeyView): string
  /** the key's wallet when it's on this device: its Wallet cell links to its page */
  walletId?(k: KeyView): string | undefined
  signers?: WalletOption[]; signedOut?: boolean; wallets: WalletOption[]; onKeys(wallet: string): Promise<KeyInfo[]>; canEditName?: boolean
  onAdd(raw: string, name: string, keyWallet: string, signWith?: string): Promise<void>; onRemove(key: Address, signWith?: string): Promise<void>
  onEdit(key: Address, name: string, wallet: string, signWith?: string): Promise<void>
  sel?: string; onSel(sel?: string, replace?: boolean, ifSel?: string): void; onOpenGroup(alias: string): void; onEditEntry(sel: string): void
}) {
  const [by, setBy] = useState<string>()
  const [adding, setAdding] = useState(false)
  const signers = p.signers ?? []
  const signWith = chosen(signers, by)
  const g = p.group, keys = g.keys, title = labelOf(p.installed ?? [], g.name)
  const open = p.sel ? keys.find((k) => same(k.key, p.sel)) : undefined
  const add = signers.length ? { label: 'Add key', onClick: () => setAdding(true) }
    : p.signedOut || p.signers ? { label: 'Add key', onClick: () => {}, disabled: p.signedOut ? 'Sign in to add' : `Only members of ${title} can change it.` } : undefined
  return (
    <section aria-label={`Key group ${title}`} style={{ ...card, padding: 20, gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Key group {title}</h3>
        <SignWith options={signers} value={signWith} onChange={setBy} />
      </div>
      <Table rows={keys} empty="No keys." add={add} onSelect={(k) => p.onSel(k.key.toLowerCase())} selected={(k) => k === open} columns={[
        { title: 'Name', cell: (k) => <><span style={{ fontSize: 14, ...(k.registered === false ? { color: C.muted } : { fontWeight: 600 }) }}>{k.name}</span>{same(k.key, p.me) && <span style={chip}>This device</span>}</> },
        { title: 'Key', cell: (k) => <span title={k.key}><EditEntry chainId={p.chainId} k={k.key} onGo={p.onEditEntry}><span style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(k.key)}</span></EditEntry></span> },
        { title: 'Wallet', cell: (k) => { const w = p.walletId?.(k); return w ? <WalletLink id={w}>{p.walletLabel(k)}</WalletLink> : p.walletLabel(k) } },
        { title: 'Added', cell: (k) => addedOn(k.addedAt) },
      ]} rowAction={(k) => <EditEntry chainId={p.chainId} k={k.key} onGo={p.onEditEntry} />} />
      {open && <MemberDetail key={open.key} chain={p.chain} group={g} installed={p.installed} k={open} entry={p.entries?.find((e) => same(e.key, open.key))} me={p.me}
        wallet={p.walletLabel(open)} wallets={p.wallets} canEditName={p.canEditName}
        onRemove={() => p.onRemove(open.key, signWith)} onEdit={(name, wallet) => p.onEdit(open.key, name, wallet, signWith)}
        onSel={p.onSel} onOpenGroup={p.onOpenGroup} editEntry={<EditEntry chainId={p.chainId} k={open.key} onGo={p.onEditEntry} />} />}
      {adding && <AddKeyModal group={title} wallets={p.wallets} onKeys={p.onKeys} onChain={keys} onClose={() => setAdding(false)}
        onAdd={(raw, name, wallet) => p.onAdd(raw, name, wallet, signWith)} />}
    </section>
  )
}

/**
 * Member `k`'s KeyDrawer (its Key entry `entry` when it has one) with `Remove from group` (this device's key in `me` asks
 * first; the last key can't go), `Edit name` (an entry, and `canEditName`) and `editEntry`, and those dialogs. `dialog`: the one open
 * at first. Removing it closes the drawer (replace: Back shouldn't reopen a key that's gone).
 */
export function MemberDetail(p: {
  chain: string; group: Group; installed?: ContractView[]; k: KeyView; entry?: KeyEntryView; me?: Address; wallet: string; wallets: WalletOption[]; canEditName?: boolean
  onRemove(): Promise<void>; onEdit(name: string, wallet: string): Promise<void>; onSel(sel?: string, replace?: boolean, ifSel?: string): void; onOpenGroup(alias: string): void
  dialog?: 'confirm' | 'edit'; editEntry?: ReactNode
}) {
  const [dialog, setDialog] = useState(p.dialog)
  const { busy, error, run } = useRun(keyGroupError)
  const { k, entry, group: g } = p
  const done = () => setDialog(undefined)
  const remove = () => p.onRemove().then(() => { done(); p.onSel(undefined, true, k.key) })
  const last = g.keys.length === 1
  const canRemove = !busy && !last
  return <>
    <KeyDrawer entry={entry ?? k} wallet={p.wallet} groups={(entry?.groups ?? [g.name]).map((alias) => ({ name: labelOf(p.installed ?? [], alias), alias }))}
      onOpenGroup={p.onOpenGroup} onClose={() => p.onSel(undefined)} actions={<>
        <button type="button" disabled={!canRemove} title={last ? 'A key group needs at least one key.' : undefined} className="hov" style={small(canRemove)}
          onClick={() => (same(k.key, p.me) && g.name === 'me' ? setDialog('confirm') : run(remove))}>Remove from group</button>
        {entry && p.canEditName && <button type="button" disabled={busy} onClick={() => setDialog('edit')} className="hov" style={small(!busy)}>Edit name</button>}
        {p.editEntry}
        {alert(error)}
      </>} />
    {dialog === 'confirm' && p.me && (
      <Modal title="Remove this device’s key?" intro={ownKeyConfirm(p.chain, p.me, remove).intro}
        cancelLabel="Keep it" confirmLabel="Remove" canConfirm={!busy} canClose={!busy} error={error} onConfirm={() => run(remove)} onClose={done} />
    )}
    {dialog === 'edit' && entry && <EditKeyModal entry={entry} wallets={p.wallets} onClose={done}
      onSave={(_, name, wallet) => p.onEdit(name, wallet).then(done)} />}
  </>
}
