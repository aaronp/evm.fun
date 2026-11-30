import { useEffect, useState } from 'react'
import { hexToBytes, type Abi, type Hex } from 'viem'
import { compileInWorker, type CompileResult } from '@evmb/solc'
import { formatRecipe, sha256Hex, type Draft } from '@evmb/workspace'
import { Modal } from '../shell/Modal'
import { text } from '../state'
import { C, S } from '../theme'
import { builtinContract, items, type Item } from './catalogue'
import { CreateTab, forkDraft, type NewDraft } from './CreateTab'
import type { Market } from '../apps/kinds'
import { loadIndex, loadSource, type MarketEntry } from './market'

export type Built = { abi: Abi; bytecode: Hex; recipe: string }

const MARKET_KEY = 'evmb-app-market'
const MARKET_URL: string = import.meta.env.VITE_MARKET_URL ?? ''

/** The marketplace URL (remembered in this browser) and its index, loaded while `on`. */
export function useMarket(on: boolean): Market & { setUrl(url: string): void; loaded: boolean } {
  const [url, setUrlState] = useState(() => { try { return localStorage.getItem(MARKET_KEY) ?? MARKET_URL } catch { return MARKET_URL } })
  const [got, setGot] = useState<{ url: string; entries?: MarketEntry[]; error?: string }>()
  useEffect(() => {
    if (!on || !url || got?.url === url) return
    let live = true
    loadIndex(url).then((entries) => { if (live) setGot({ url, entries }) }, (e) => { if (live) setGot({ url, error: text(e) }) })
    return () => { live = false }
  }, [on, url])
  const setUrl = (u: string) => { setUrlState(u); try { localStorage.setItem(MARKET_KEY, u) } catch {} }
  const cur = got?.url === url ? got : undefined
  // loaded: its index read (or failed), or none set
  return { url, setUrl, entries: cur?.entries ?? [], error: cur?.error, loaded: !url || !!cur }
}

/** What to deploy for `item`: a built-in from the package; a market entry compiled from its fetched source. */
export async function build(item: Pick<Item, 'source' | 'id' | 'entry'>, url: string, compile: (src: string, file: string) => Promise<CompileResult> = compileInWorker, f?: typeof fetch): Promise<Built> {
  if (item.source === 'builtin') {
    const b = builtinContract(item.id)!
    return { abi: b.abi as Abi, bytecode: b.bytecode, recipe: formatRecipe({ kind: 'builtin', id: item.id, sha256: await sha256Hex(hexToBytes(b.bytecode)) }) }
  }
  const e = item.entry!
  const source = await loadSource(url, e, f)
  const r = await compile(source, e.source.split('/').pop()!)
  const errors = r.errors.filter((x) => x.severity === 'error')
  if (errors.length) throw new Error(errors.map((x) => x.message).join('\n'))
  const c = e.contract ? r.contracts.find((x) => x.name === e.contract) : r.contracts.at(-1)
  if (!c) throw new Error(`${e.contract ?? 'A contract'} isn’t in ${e.source}.`)
  return {
    abi: c.abi as Abi, bytecode: c.bytecode,
    recipe: formatRecipe({ kind: 'market', index: url, id: e.id, version: e.version, contract: c.name, sha256: await sha256Hex(source) }),
  }
}

/** Contracts / Create your own: the editor's drafts — a blank contract, a fork of a marketplace one, your drafts. */
export function CreatePage(p: {
  market: Market; drafts: Draft[]; onBack(): void
  onNewDraft(d: NewDraft): Promise<void>; onOpenDraft(d: Draft): void; onDeleteDraft(id: string): void
}) {
  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
        <button type="button" onClick={p.onBack} className="hov" style={{ border: 0, padding: 0, background: 'transparent', font: 'inherit', color: C.muted, cursor: 'pointer' }}>Contracts</button>
        {' / Create your own'}
      </h2>
      <CreateTab market={items(p.market.entries, p.market.url)} drafts={p.drafts} onCreate={p.onNewDraft}
        onFork={async (i) => p.onNewDraft(await forkDraft(i, p.market.url))} onOpen={p.onOpenDraft} onDelete={p.onDeleteDraft} />
    </div>
  )
}

/** Marketplace…: the index URL the Available section lists (remembered in this browser), and its load error. */
export function MarketDialog(p: { url: string; error?: string; onUrl(url: string): void; onClose(): void }) {
  const [url, setUrl] = useState(p.url)
  return (
    <Modal title="Marketplace" intro="Contracts listed by this index show under Available." error={p.error} confirmLabel="Save" canConfirm
      onConfirm={() => { p.onUrl(url.trim()); p.onClose() }} onClose={p.onClose}>
      <label style={S.label}>Marketplace URL
        <input type="url" autoFocus value={url} spellCheck={false} onChange={(e) => setUrl(e.target.value)} style={S.input} />
      </label>
    </Modal>
  )
}
