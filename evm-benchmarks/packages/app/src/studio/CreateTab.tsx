import { useState, type CSSProperties } from 'react'
import type { Draft } from '@evmb/workspace'
import { ago } from '../chains/view'
import { text } from '../state'
import { C, R, S } from '../theme'
import type { Item } from './catalogue'
import { loadSource } from './market'

export type NewDraft = { name: string; source: string; from?: string }

/** `Revenue share` → `RevenueShare`; a Solidity identifier, `Contract` when nothing usable is left. */
const pascal = (name: string) => {
  const s = name.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join('')
  return /^[A-Za-z]/.test(s) ? s : `Contract${s}`
}

export const starterSource = (name: string) => `// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\n\ncontract ${pascal(name)} { }\n`

/** A market item as a new draft: its source, from `market:<index url>#<id>@<version>`. */
export async function forkDraft(item: Item, url: string, f?: typeof fetch): Promise<NewDraft> {
  const e = item.entry!
  return { name: item.name, source: await loadSource(url, e, f), from: `market:${url}#${e.id}@${e.version}` }
}

const card = (built: boolean): CSSProperties => ({
  display: 'flex', flexDirection: 'column', gap: 12, padding: 22, borderRadius: 14,
  ...(built ? { background: '#FFFFFF', border: `1px solid ${C.border}` } : { background: '#F9FAFB', border: `1px dashed ${C.field}` }),
})
const title: CSSProperties = { fontSize: 16, fontWeight: 600 }
const desc: CSSProperties = { fontSize: 14, lineHeight: 1.5, color: C.muted }
const alert = (t?: string) => t && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere' }}>{t}</p>

/** The Deploy page's "Create your own" tab: Blank contract, Fork a marketplace contract, Import compiled (not built), Your drafts. */
export function CreateTab(p: {
  market: Item[]; drafts: Draft[]
  onCreate(d: NewDraft): Promise<void> | void; onFork(item: Item): Promise<void> | void; onOpen(d: Draft): void; onDelete(id: string): void
}) {
  const [name, setName] = useState('')
  const [fork, setFork] = useState(p.market[0]?.key)
  const forked = p.market.find((i) => i.key === fork) ?? p.market[0]
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<{ card: 'blank' | 'fork'; text: string }>()
  const run = (c: 'blank' | 'fork', go: () => Promise<void> | void) => async () => {
    setErr(undefined)
    setBusy(true)
    try { await go() } catch (e) { setErr({ card: c, text: text(e) }) } finally { setBusy(false) }
  }
  const canCreate = !busy && name.trim() !== ''
  const canFork = !busy && !!forked

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <div style={{ ...card(true), border: `2px solid ${C.accent}` }}>
          <span style={title}>Blank contract</span>
          <label style={S.label}>Name
            <input type="text" value={name} placeholder="e.g. Revenue share" onChange={(e) => setName(e.target.value)} style={S.input} />
          </label>
          {err?.card === 'blank' && alert(err.text)}
          <button type="button" disabled={!canCreate} style={S.primary(canCreate)}
            onClick={run('blank', () => p.onCreate({ name: name.trim(), source: starterSource(name) }))}>Create and edit</button>
        </div>
        <div style={card(true)}>
          <span style={title}>Fork a marketplace contract</span>
          <span style={desc}>Start from an existing contract's source.</span>
          <select aria-label="Marketplace contract" value={forked?.key ?? ''} disabled={!p.market.length} onChange={(e) => setFork(e.target.value)} style={S.input}>
            {p.market.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}
          </select>
          {err?.card === 'fork' && alert(err.text)}
          <button type="button" disabled={!canFork} style={S.primary(canFork)} onClick={run('fork', () => p.onFork(forked!))}>Fork and edit</button>
        </div>
        <div style={card(false)}>
          <span style={title}>Import compiled</span>
          <span style={desc}>Upload bytecode and ABI from your own toolchain.</span>
          <span style={{ alignSelf: 'flex-start', padding: '3px 8px', borderRadius: R.pill, background: C.disabledBg, color: C.text, fontSize: 12, fontWeight: 600 }}>Not in this prototype yet</span>
        </div>
      </div>
      {p.drafts.length > 0 && (
        <section aria-label="Your drafts" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Your drafts</h3>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 }}>
            {p.drafts.map((d, i) => (
              <li key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', ...(i && { borderTop: `1px solid ${C.divider}` }) }}>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{d.name}</span>
                  <span style={{ fontSize: 12, color: C.muted }}>Updated {ago(Date.now(), d.updatedAt)}</span>
                </span>
                <button type="button" onClick={() => p.onOpen(d)} style={S.secondary()}>Open</button>
                <button type="button" aria-label={`Delete ${d.name}`} onClick={() => { if (confirm(`Delete “${d.name}”?`)) p.onDelete(d.id) }} style={{ ...S.secondary(), color: C.error }}>Delete</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
