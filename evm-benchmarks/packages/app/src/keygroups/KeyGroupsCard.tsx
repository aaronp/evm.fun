import { useEffect, useState } from 'react'
import type { Address } from 'viem'
import { PREDATES, type KeyGroupView, type KeyView } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import { labelOf } from '../contracts/view'
import { ChainKeysCard, alert, card, h3, muted } from '../identity/IdentityCard'
import { C, FONT, short } from '../theme'
import type { WalletOption } from '../wallets/SignWith'
import { NewKeyGroupModal } from './NewKeyGroupModal'
import { Table } from './Table'
import { walletMix } from './view'

const link = { padding: 0, border: 0, background: 'none', font: 'inherit', fontWeight: 600, color: C.accent, cursor: 'pointer' } as const

/**
 * Chain `chain`'s key groups (`groups`: undefined while read; `me` first) with the wallets holding their keys
 * (`walletOf`, labelled from `wallets`), each by its label (plan 42). New key group creates one; a group's name opens its keys in ChainKeysCard,
 * signed through its members' wallets (`signersOf`), with Remove group for all but `me`. Each change rejects with the
 * message to show.
 */
export function KeyGroupsCard(p: {
  chain: string; groups?: KeyGroupView[]; error?: string; me?: Address
  /** why New key group is disabled (not an admin of the chain) */
  denied?: string
  wallets: WalletOption[]; walletOf(k: KeyView): string; onKeys(wallet: string): Promise<KeyInfo[]>; signersOf(group: Address): Promise<WalletOption[]>
  onCreate(name: string, first: { raw: string; name: string; wallet: string }): Promise<void>
  onAdd(group: Address, raw: string, name: string, keyWallet: string, signWith?: string): Promise<void>
  onRemove(group: Address, key: Address, signWith?: string): Promise<void>; onRemoveGroup(name: string): Promise<void>
}) {
  const [open, setOpen] = useState<string>()
  const [creating, setCreating] = useState(false)
  const [signers, setSigners] = useState<{ at: Address; list: WalletOption[] }>()
  const g = p.groups?.find((x) => x.name === open)
  const label = (k: KeyView) => { const id = p.walletOf(k); return p.wallets.find((w) => w.id === id)?.label ?? id }
  // its members' wallets, re-read as its keys change (unread: no Sign with, the default signs)
  useEffect(() => {
    if (!g) return
    let live = true
    p.signersOf(g.address).then((list) => { if (live) setSigners({ at: g.address, list }) }, () => {})
    return () => { live = false }
  }, [g?.address, g?.keys.length])
  return (
    <>
      <section aria-label="Key groups" style={card}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {h3('Key groups')}
          {muted('Groups of keys on this chain, each from any of your wallets.')}
        </div>
        {p.error === PREDATES ? muted(PREDATES) : p.error ? alert(p.error) : !p.groups ? muted('Reading…') : (
          <Table rows={p.groups} empty="No key groups yet." action={{ label: 'New key group', onClick: () => setCreating(true), disabled: p.denied }} columns={[
            { title: 'Name', cell: (r) => <button type="button" onClick={() => setOpen(r.name)} aria-label={`Open key group ${labelOf(p.groups!, r.name)}`} style={link}>{labelOf(p.groups!, r.name)}</button> },
            { title: 'Address', cell: (r) => <span title={r.address} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.address)}</span> },
            { title: 'Keys', cell: (r) => r.keys.length },
            { title: 'Wallets', cell: (r) => walletMix(r.keys, p.walletOf, p.wallets) },
          ]} />
        )}
      </section>
      {g && <ChainKeysCard key={g.address} chain={p.chain} group={g} me={p.me} walletLabel={label}
        signers={signers?.at === g.address ? signers.list : undefined} wallets={p.wallets} onKeys={p.onKeys}
        onAdd={(raw, name, keyWallet, by) => p.onAdd(g.address, raw, name, keyWallet, by)} onRemove={(key, by) => p.onRemove(g.address, key, by)}
        onRemoveGroup={g.name === 'me' || g.name === 'admins' ? undefined : () => p.onRemoveGroup(g.name).then(() => setOpen(undefined))} />}
      {creating && <NewKeyGroupModal chain={p.chain} wallets={p.wallets} onKeys={p.onKeys} onClose={() => setCreating(false)}
        onCreate={async (name, first) => { await p.onCreate(name, first); setCreating(false); setOpen(name) }} />}
    </>
  )
}
