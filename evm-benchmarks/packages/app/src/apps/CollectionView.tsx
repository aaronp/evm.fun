// A multi-instance kind's app (or Other contracts): a table of its instances, each opening its own view.
import type { ContractView } from '@evmb/workspace'
import { TYPES, tile } from '../contracts/view'
import { Table } from '../keygroups/Table'
import { C, link } from '../theme'
import { labelOf, type Collection } from './group'

/** `New key group`, `New HTTP API`: the kind's name, its first letter lowered unless it starts an acronym. */
const newLabel = (name: string) => `New ${/^.[A-Z]/.test(name) ? name : name[0]!.toLowerCase() + name.slice(1)}`

/**
 * `Contracts / <title>`, then its instances (in display order): Name (the label), Address and the kind's summary (`summaries`, by alias); a row opens
 * that instance. A round ＋ `New <kind name>` (a known kind, once `canInstall` is read or while signed out) opens the Install
 * dialog; without Deploy permission it shows disabled with why (`denied`, the chain's reason; else `Sign in to add` while signed out). No gear here.
 */
export function CollectionView(p: { entry: Collection; summaries?: Record<string, string>; canInstall?: boolean; denied?: string; signedOut?: boolean; onBack(): void; onOpen(alias: string): void; onNew(): void }) {
  const { entry: e } = p
  const type = e.kind?.type ?? 'Custom'
  const columns = [
    { title: 'Name', cell: (c: ContractView) => <button type="button" onClick={() => p.onOpen(c.name)} style={{ ...link, fontWeight: 600 }}>{labelOf(e.collection, c.name)}</button> },
    { title: 'Address', cell: (c: ContractView) => <code style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{c.address}</code> },
    ...(e.kind?.summary ? [{ title: 'Summary', cell: (c: ContractView) => p.summaries?.[c.name] ?? '' }] : []),
  ]
  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '20px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: C.muted }}>
        <button type="button" onClick={p.onBack} style={link}>Contracts</button> / <span>{e.title}</span>
      </nav>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span aria-hidden="true" style={tile(type, 40, 10)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[type].icon} /></svg>
        </span>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{e.title}</h2>
      </div>
      <Table columns={columns} rows={e.collection} empty="None installed"
        add={e.kind && (p.canInstall !== undefined || p.signedOut) ? { label: newLabel(e.kind.name), onClick: p.onNew,
          disabled: p.canInstall === true ? undefined : p.denied ?? (p.signedOut ? 'Sign in to add' : 'You don’t have Deploy permission.') } : undefined} />
    </div>
  )
}
