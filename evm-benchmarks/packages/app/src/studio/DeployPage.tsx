import { useEffect, useState, type CSSProperties } from 'react'
import { hexToBytes, type Abi, type AbiParameter, type Hex } from 'viem'
import { compileInWorker, type CompileResult } from '@evmb/solc'
import { formatRecipe, sha256Hex, type ChainRecord, type ContractView, type Draft, type Install } from '@evmb/workspace'
import { apiName, isApi } from '../apis/view'
import { TYPES, tile } from '../contracts/view'
import { cancelled, text } from '../state'
import { C, FONT, R, S } from '../theme'
import { AbiForm, parseArgs } from './AbiForm'
import { builtinContract, defaultName, installable, items, onChain, type Item } from './catalogue'
import { CreateTab, forkDraft, type NewDraft } from './CreateTab'
import { loadIndex, loadSource, type MarketEntry } from './market'

export type Market = { url: string; entries: MarketEntry[]; error?: string }
type Built = { abi: Abi; bytecode: Hex; recipe: string }

const MARKET_KEY = 'evmb-app-market'
const MARKET_URL: string = import.meta.env.VITE_MARKET_URL ?? ''

/** The marketplace URL (remembered in this browser) and its index, loaded while `on`. */
export function useMarket(on: boolean): Market & { setUrl(url: string): void } {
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
  return { url, setUrl, entries: cur?.entries ?? [], error: cur?.error }
}

/** What to deploy for `item`: a built-in from the package; a market entry compiled from its fetched source. */
export async function build(item: Item, url: string, compile: (src: string, file: string) => Promise<CompileResult> = compileInWorker, f?: typeof fetch): Promise<Built> {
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

const chip = (on: boolean): CSSProperties => ({
  minHeight: 36, padding: '0 12px', borderRadius: R.pill, font: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer',
  ...(on ? { background: C.ink, color: '#FFFFFF', border: `1px solid ${C.ink}` } : { background: '#FFFFFF', color: C.text, border: `1px solid ${C.field}` }),
})
const seg = (on: boolean): CSSProperties => ({
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 38, padding: '0 12px', border: 0, borderRadius: 8,
  font: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer',
  ...(on ? { background: '#FFFFFF', color: C.ink, boxShadow: '0 1px 2px rgba(16,24,40,.12)' } : { background: 'transparent', color: C.muted }),
})
const pill = (bg: string, fg: string, weight = 500): CSSProperties => ({ padding: '3px 8px', borderRadius: R.pill, background: bg, color: fg, fontSize: 12, fontWeight: weight })
const glyph = (d: string, size: number, stroke: number) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)

/**
 * The prototype's "Deploy a contract" (studio) pane: Marketplace tab with type chips, cards and the selected one's
 * panel. `onInstall` gets the contract to deploy and name; its refusal shows inline as given. Create your own
 * (and a market item's Edit source) makes drafts with `onNewDraft`, which opens the editor. HTTP API takes a contract
 * of the chain as its target and its routes (blank: the target's default) and goes to `onAddApi`.
 */
export function DeployPage(p: {
  chain: ChainRecord; installed: ContractView[]; canInstall?: boolean; market: Market; select?: string
  drafts: Draft[]; tab?: 'market' | 'create'
  onMarketUrl(url: string): void; onInstall(c: Install): Promise<void>
  onAddApi?(a: { name: string; target: ContractView; routes: string }): Promise<void>
  onNewDraft(d: NewDraft): Promise<void>; onOpenDraft(d: Draft): void; onDeleteDraft(id: string): void
}) {
  const [tab, setTab] = useState(p.tab ?? 'market')
  const [cat, setCat] = useState('All')
  const [picked, setPicked] = useState(p.select)
  const all = items(p.market.entries, p.market.url)
  const sel = all.find((i) => i.key === picked) ?? all[0]!
  const taken = p.installed.map((c) => c.name)
  // the name and args typed for the selected item (until then: the default name, no args)
  const [form, setForm] = useState<{ key: string; name?: string; values: string[]; target?: string; routes?: string }>()
  const typed = form?.key === sel.key ? form : { key: sel.key, values: [] }
  // HTTP API: a target picked from the chain's contracts (not another API), not its constructor's raw inputs
  const api = sel.source === 'builtin' && sel.id === 'http-api'
  const targets = p.installed.filter((c) => !isApi(c))
  const target = targets.find((c) => c.name === typed.target)
  const name = typed.name ?? (target ? apiName(target.name, taken) : defaultName(sel.id, taken))
  const [built, setBuilt] = useState<Record<string, Built | { error: string }>>({})
  const b = built[sel.key]
  useEffect(() => {
    if (b) return
    let live = true
    build(sel, p.market.url).then((x) => { if (live) setBuilt((m) => ({ ...m, [sel.key]: x })) },
      (e) => { if (live) setBuilt((m) => ({ ...m, [sel.key]: { error: text(e) } })) })
    return () => { live = false }
  }, [sel.key, !!b])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<{ key: string; text: string }>()

  const cats = ['All', ...new Set(all.map((i) => i.type))]
  const reason = installable(sel, p.chain) ?? (p.canInstall === false ? `You don’t have Deploy permission on ${p.chain.name}.` : undefined)
  const ready = b && 'abi' in b ? b : undefined
  const inputs: readonly AbiParameter[] = (ready?.abi.find((x) => x.type === 'constructor') as { inputs?: AbiParameter[] } | undefined)?.inputs ?? []
  const canDeploy = !reason && p.canInstall === true && !!ready && !busy && (!api || (!!target && !!p.onAddApi))
  const shownErr = err?.key === sel.key ? err.text : b && 'error' in b ? b.error : undefined

  const deploy = async () => {
    if (!ready) return
    if (api) {
      setErr(undefined)
      setBusy(true)
      try { await p.onAddApi!({ name, target: target!, routes: typed.routes ?? '' }) } catch (e) { if (!cancelled(e)) setErr({ key: sel.key, text: text(e) }) } finally { setBusy(false) }
      return
    }
    const parsed = parseArgs(inputs, typed.values)
    if ('error' in parsed) return setErr({ key: sel.key, text: parsed.error })
    setErr(undefined)
    setBusy(true)
    try {
      await p.onInstall({ name, abi: ready.abi, bytecode: ready.bytecode, args: parsed.args, recipe: ready.recipe })
    } catch (e) {
      if (!cancelled(e)) setErr({ key: sel.key, text: text(e) })
    } finally { setBusy(false) }
  }
  const pick = (i: Item) => { setPicked(i.key); setErr(undefined) }
  const fork = async (i: Item) => p.onNewDraft(await forkDraft(i, p.market.url))
  // busy: a second click doesn't fork a second draft
  const editSource = async () => {
    setErr(undefined)
    setBusy(true)
    try { await fork(sel) } catch (e) { if (!cancelled(e)) setErr({ key: sel.key, text: text(e) }) } finally { setBusy(false) }
  }

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: '1 1 240px' }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>Deploy a contract</h2>
          <span style={{ fontSize: 13, color: C.muted }}>To {p.chain.name}</span>
        </div>
        <div role="tablist" aria-label="Source" style={{ display: 'flex', padding: 3, gap: 2, background: C.disabledBg, borderRadius: R.md }}>
          {([['market', 'Marketplace'], ['create', 'Create your own']] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k ? 'true' : 'false'} onClick={() => setTab(k)} style={seg(tab === k)}>{label}</button>
          ))}
        </div>
      </div>

      {tab === 'market' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 20 }}>
          <section aria-label="Marketplace" style={{ flex: '999 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div role="group" aria-label="Category" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {cats.map((c) => <button key={c} type="button" onClick={() => setCat(c)} aria-pressed={c === cat ? 'true' : 'false'} style={chip(c === cat)}>{c}</button>)}
            </div>
            <label style={S.label}>Marketplace URL
              {/* applied on blur or Enter, not per keystroke */}
              <input key={p.market.url} type="url" defaultValue={p.market.url} spellCheck={false} style={S.input}
                onBlur={(e) => { const u = e.target.value.trim(); if (u !== p.market.url) p.onMarketUrl(u) }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            </label>
            {p.market.error && <p role="alert" style={{ margin: 0, padding: 14, borderRadius: R.md, background: C.errorBg, border: `1px solid ${C.errorBorder}`, fontSize: 14, color: C.error, overflowWrap: 'anywhere' }}>{p.market.error}</p>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
              {all.filter((i) => cat === 'All' || i.type === cat).map((i) => {
                const on = i.key === sel.key
                return (
                  <button key={i.key} type="button" onClick={() => pick(i)} aria-pressed={on ? 'true' : 'false'} className="card"
                    style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, background: '#FFFFFF', borderRadius: 14, font: 'inherit', color: C.ink, cursor: 'pointer', ...(on ? { border: `2px solid ${C.accent}`, boxShadow: `0 0 0 4px ${C.accentSoft}` } : { border: `1px solid ${C.border}` }) }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                      <span aria-hidden="true" style={tile(i.type, 44, 11)}>{glyph(TYPES[i.type].icon, 22, 2)}</span>
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: 15, fontWeight: 600 }}>{i.name}</span>
                        <span style={{ fontSize: 12, color: C.muted }}>{i.type} · {i.version}</span>
                      </span>
                    </span>
                    <span style={{ fontSize: 13, lineHeight: 1.45, color: C.muted, textAlign: 'left' }}>{i.desc}</span>
                    <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <span style={pill('#F2F4F7', C.text)}>{i.publisher}</span>
                      {onChain(i, p.installed, p.market.url) && <span style={pill('#ECFDF3', '#067647')}>On this chain</span>}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
          <aside aria-label="Selected contract" style={{ flex: '1 1 300px', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 16, padding: 22, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span aria-hidden="true" style={tile(sel.type, 56, 14)}>{glyph(TYPES[sel.type].icon, 28, 1.8)}</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{sel.name}</h3>
                <span style={{ fontSize: 13, color: C.muted }}>{sel.type} · {sel.version} · {sel.publisher}</span>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: C.text }}>{sel.desc}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: R.lg, background: '#F9FAFB', border: `1px solid ${C.disabledBg}` }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>This contract's own permissions</span>
              <span style={{ fontSize: 13, lineHeight: 1.5, color: C.muted }}>
                {sel.roles.length ? 'Separate from chain access. Each role starts as just you; change them from the contract afterwards.' : 'None. Anyone with chain access can use it.'}
              </span>
              {sel.note && <span style={{ fontSize: 13, lineHeight: 1.5, color: C.muted }}>{sel.note}</span>}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {sel.roles.map((r) => <span key={r} style={{ ...pill('#FFFAEB', C.warn, 600), padding: '4px 10px' }}>{r}</span>)}
              </div>
            </div>
            {sel.source === 'market' && !b && <span style={{ fontSize: 13, color: C.muted }}>Compiling…</span>}
            {api
              ? <>
                  <label style={S.label}>Contract
                    <select value={typed.target ?? ''} disabled={busy} onChange={(e) => setForm({ ...typed, target: e.target.value })} style={S.input}>
                      <option value="">Choose a contract…</option>
                      {targets.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </select>
                  </label>
                  <label style={S.label}>Routes
                    <textarea value={typed.routes ?? ''} disabled={busy} spellCheck={false} rows={6} placeholder="Blank: every view function of the contract, at its name"
                      onChange={(e) => setForm({ ...typed, routes: e.target.value })} style={{ ...S.input, padding: 12, fontFamily: FONT.mono, fontSize: 13, resize: 'vertical' }} />
                  </label>
                </>
              : <AbiForm inputs={inputs} values={typed.values} disabled={busy} onChange={(values) => setForm({ ...typed, name, values })} />}
            <label style={S.label}>Name on this chain
              <input type="text" value={name} disabled={busy} spellCheck={false} onChange={(e) => setForm({ ...typed, name: e.target.value })} style={S.input} />
            </label>
            {sel.source === 'market' && <button type="button" onClick={editSource} disabled={busy} style={{ ...S.secondary(!busy), alignSelf: 'flex-start' }}>Edit source</button>}
            {shownErr && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, whiteSpace: 'pre-wrap' }}>{shownErr}</p>}
            {reason && <p style={{ margin: 0, fontSize: 13, color: C.warn }}>{reason}</p>}
            <button type="button" onClick={deploy} disabled={!canDeploy} aria-busy={busy ? 'true' : undefined} style={S.primary(canDeploy)}>Deploy to {p.chain.name}</button>
          </aside>
        </div>
      )}
      {tab === 'create' && (
        <CreateTab market={all.filter((i) => i.source === 'market')} drafts={p.drafts} onCreate={p.onNewDraft} onFork={fork}
          onOpen={p.onOpenDraft} onDelete={p.onDeleteDraft} />
      )}
    </div>
  )
}
