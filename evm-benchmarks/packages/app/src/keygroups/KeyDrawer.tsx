import type { MouseEvent, ReactNode } from 'react'
import type { KeyEntryView, KeyView } from '@evmb/workspace'
import { Drawer } from '../shell/Drawer'
import { formatNav } from '../nav'
import { C, FONT, S, addedOn, link } from '../theme'

/** A link to wallet `id`'s page (?s=wallets&app=id): a plain click navigates in place, as Back/Forward would. */
export function WalletLink(p: { id: string; children: ReactNode }) {
  const href = formatNav({ s: 'wallets', app: p.id }, '')
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    history.pushState(history.state, '', `${location.pathname}${formatNav({ s: 'wallets', app: p.id }, location.search)}${location.hash}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }
  return <a href={href} onClick={go} style={{ ...link, textDecoration: 'none' }}>{p.children}</a>
}

const copy = (t: string) => void navigator.clipboard?.writeText(t).catch(() => {})

function Field(p: { label: string; children: ReactNode }) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>{p.label}</span>
    <div style={{ fontSize: 14, color: C.text, display: 'flex', alignItems: 'flex-start', gap: 8 }}>{p.children}</div>
  </div>
}

/** A hex value in full, with a Copy button named `label`. */
const Hex = (p: { value: string; label: string }) => <>
  <code style={{ fontFamily: FONT.mono, fontSize: 12, overflowWrap: 'anywhere', flex: 1 }}>{p.value}</code>
  <button type="button" aria-label={p.label} onClick={() => copy(p.value)} className="hov" style={{ ...S.secondary(true), minHeight: 32, padding: '0 10px', fontSize: 12, flex: 'none' }}>Copy</button>
</>

/**
 * A key's detail drawer (`entry`: a key group member, or a Key entry, whose public key shows when known): name, full address,
 * public key, wallet (`wallet`: its label), algorithm, added, the key groups it's in (`groups`, each opening that group's app
 * by alias), then `actions`. `walletId` (a wallet on this device) links the wallet to its page; `onEditName` shows a
 * pencil by the name on hover or focus. Named `entry`, not `key`: React keeps `key` for itself.
 */
export function KeyDrawer(p: { entry: KeyView | KeyEntryView; wallet: string; groups: { name: string; alias: string }[]; actions: ReactNode; onOpenGroup(alias: string): void; onClose(): void; walletId?: string; onEditName?(): void }) {
  const k = p.entry
  const pub = 'publicKey' in k ? k.publicKey : ''
  return (
    <Drawer title={k.name || 'Key'} onClose={p.onClose}>
      <div className="hover-reveal"><Field label="Name">{k.name || '—'}{p.onEditName &&
        <button type="button" aria-label="Edit" title="Edit" onClick={p.onEditName} className="row-action hov" style={{ ...link, color: C.muted, lineHeight: 1 }}>✎</button>}</Field></div>
      <Field label="Address"><Hex value={k.key} label="Copy address" /></Field>
      {pub && <Field label="Public key"><Hex value={pub} label="Copy public key" /></Field>}
      <Field label="Wallet">{p.walletId ? <WalletLink id={p.walletId}>{p.wallet}</WalletLink> : p.wallet}</Field>
      <Field label="Algorithm">{k.algorithm || '—'}</Field>
      <Field label="Added">{addedOn(k.addedAt)}</Field>
      <Field label="In key groups">{p.groups.length
        ? <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{p.groups.map((g) => <button key={g.alias} type="button" onClick={() => p.onOpenGroup(g.alias)} style={link}>{g.name}</button>)}</span>
        : '—'}</Field>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{p.actions}</div>
    </Drawer>
  )
}
