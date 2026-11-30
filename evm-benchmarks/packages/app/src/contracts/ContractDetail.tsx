import { useContext, useEffect, useState, type ReactNode } from 'react'
import type { Abi, AbiFunction } from 'viem'
import { compileInWorker } from '@evmb/solc'
import { defaultMapping, mappingText, parseRecipe, type ChainRecord, type Contact, type ContractView, type EventView, type Group, type Workspace } from '@evmb/workspace'
import type { Address } from 'viem'
import { ApiPage } from '../apis/ApiPage'
import { ApisCard } from '../apis/ApisCard'
import { apiName, apisFor, isApi, ownRoutes } from '../apis/view'
import { Ctx, cancelled, readError, text } from '../state'
import { AbiForm, parseArgs } from '../studio/AbiForm'
import type { MarketEntry } from '../studio/market'
import { resolveAbi, type Resolved } from '../studio/resolve'
import { C, FONT, R, S } from '../theme'
import { TYPES, card, contractCard, permBadge, tile } from './view'

type Market = { url: string; entries: MarketEntry[] }
const h3 = (t: string) => <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{t}</h3>
const alert = (t: string) => <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere' }}>{t}</p>
const note = (t: string) => <p style={{ margin: 0, padding: 14, borderRadius: R.md, background: '#FFFAEB', border: '1px solid #FEDF89', fontSize: 14, color: '#93370D' }}>{t}</p>

/** A decoded value as text: strings as they are, the rest as JSON with big integers exact. */
const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x)) ?? '')

/** A market recipe's source file, when the current index lists its entry; else the index it came from. */
function sourceUrl(recipe: string, market?: Market): string | undefined {
  const r = parseRecipe(recipe)
  if (r?.kind !== 'market') return
  const e = r.index === market?.url ? market.entries.find((x) => x.id === r.id) : undefined
  try { return e ? new URL(e.source, r.index).href : new URL(r.index).href } catch { return }
}

/** One function: its inputs, `Call` or `Send`, and the result or revert reason inline. */
function Fn(p: { f: AbiFunction; action: 'Call' | 'Send'; onRun(args: unknown[]): Promise<unknown> }) {
  const [values, setValues] = useState<string[]>([])
  const [out, setOut] = useState<{ result?: unknown; error?: string; done?: boolean }>({})
  const [busy, setBusy] = useState(false)
  const run = () => {
    const a = parseArgs(p.f.inputs, values)
    if ('error' in a) return setOut({ error: a.error })
    setBusy(true)
    setOut({})
    p.onRun(a.args).then((result) => setOut({ result, done: true }), (e) => setOut(cancelled(e) ? {} : { error: text(e) }))
      .finally(() => setBusy(false))
  }
  return (
    <li style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 16, borderTop: `1px solid ${C.divider}` }}>
      <h4 style={{ margin: 0, fontFamily: FONT.mono, fontSize: 14, fontWeight: 600 }}>{p.f.name}</h4>
      <AbiForm inputs={p.f.inputs} values={values} disabled={busy} onChange={(v) => { setValues(v); setOut({}) }} />
      <div><button type="button" onClick={run} disabled={busy} aria-busy={busy} style={S.secondary(!busy)}>{p.action}</button></div>
      {out.error && alert(out.error)}
      {out.done && (p.action === 'Call'
        ? <output style={{ fontFamily: FONT.mono, fontSize: 13, color: C.ink, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{show(out.result)}</output>
        : <output style={{ fontSize: 13, color: '#067647' }}>Sent.</output>)}
    </li>
  )
}

/**
 * A contract other than root's Onboarding: name, address, recipe and params; then, by its `resolved` ABI, Read (view
 * and pure functions), Write (nonpayable) and Events (`events`, newest first), or why its functions can't be shown;
 * then `children` (its APIs card, or an API's page).
 */
export function ContractDetail(p: {
  contract: ContractView; chainName: string; market?: Market
  resolved?: Resolved; events?: EventView[]; eventsError?: string
  onRead?(fn: string, args: unknown[]): Promise<unknown>; onWrite?(fn: string, args: unknown[]): Promise<void>
  children?: ReactNode
}) {
  const k = p.contract
  const c = contractCard(k, p.chainName, p.market)
  const src = sourceUrl(k.recipe, p.market)
  const field = (label: string, value: string, mono = false) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <dt style={{ fontSize: 13, fontWeight: 500, color: C.muted }}>{label}</dt>
      <dd style={{ margin: 0, fontSize: 14, color: C.ink, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', ...(mono && { fontFamily: FONT.mono }) }}>{value}</dd>
    </div>
  )
  const abi = p.resolved && 'abi' in p.resolved ? p.resolved.abi : undefined
  const fns = (abi ?? []).filter((x): x is AbiFunction => x.type === 'function')
  const list = (title: string, action: 'Call' | 'Send', fs: AbiFunction[], run?: (fn: string, args: unknown[]) => Promise<unknown>) => fs.length > 0 && (
    <section aria-label={title} style={card}>
      {h3(title)}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {fs.map((f, i) => <Fn key={`${f.name}/${i}`} f={f} action={action} onRun={(args) => run ? run(f.name, args) : Promise.reject(new Error('not ready'))} />)}
      </ul>
    </section>
  )
  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '28px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={tile(c.type, 56, 14)}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[c.type].icon} /></svg>
        </span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 260px' }}>
          <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>{c.name}</h2>
          <span style={{ fontSize: 14, color: C.muted }}>{c.sub}</span>
        </div>
        <span style={permBadge(c.perm)}>{c.perm}</span>
      </div>
      <dl style={card}>
        {field('Name', k.name)}
        {field('Address', k.address, true)}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <dt style={{ fontSize: 13, fontWeight: 500, color: C.muted }}>Recipe</dt>
          <dd style={{ margin: 0, fontSize: 14, color: C.ink, overflowWrap: 'anywhere' }}>{k.recipe}</dd>
          {src && <dd style={{ margin: 0, fontSize: 14, overflowWrap: 'anywhere' }}><a href={src} target="_blank" rel="noreferrer" style={{ color: C.accent }}>{src}</a></dd>}
        </div>
        {field('Params', k.params, true)}
      </dl>
      {p.resolved && 'changed' in p.resolved && note('The source has changed since this contract was deployed, so its functions can’t be shown.')}
      {p.resolved && 'missing' in p.resolved && note('This contract’s source isn’t available in this browser.')}
      {p.resolved && 'error' in p.resolved && alert(p.resolved.error)}
      {abi && <>
        {list('Read', 'Call', fns.filter((f) => f.stateMutability === 'view' || f.stateMutability === 'pure'), p.onRead)}
        {list('Write', 'Send', fns.filter((f) => f.stateMutability === 'nonpayable'), p.onWrite)}
        <section aria-label="Events" style={card}>
          {h3('Events')}
          {p.eventsError ? alert(p.eventsError) : p.events && (p.events.length
            ? <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
                {p.events.map((e, i) => (
                  <li key={`${e.tx}/${i}`} style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', padding: '10px 0', borderTop: i ? `1px solid ${C.divider}` : 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{e.name}</span>
                    <span style={{ flex: '1 1 240px', minWidth: 0, fontFamily: FONT.mono, fontSize: 13, color: C.text, overflowWrap: 'anywhere' }}>
                      {Object.entries(e.args).map(([n, v]) => `${n}: ${show(v)}`).join(', ')}
                    </span>
                    <span style={{ fontSize: 12, color: C.muted }}>Block {e.block}</span>
                  </li>
                ))}
              </ul>
            : <p style={{ margin: 0, fontSize: 14, color: C.muted }}>No events yet</p>)}
        </section>
      </>}
      {p.children}
    </div>
  )
}

/**
 * ContractDetail for chain `chain` on `ws`: resolves the ABI (drafts, compile, the market URL), reads events, and reloads
 * them after a write; its APIs card (the chain's HTTP APIs serving it, by their params in `contracts`). An HTTP API shows its page.
 */
export function ContractPage(p: {
  ws: Workspace; chain: ChainRecord; contract: ContractView; market: Market
  contracts?: ContractView[]; canAddApi?: boolean; origin: string; me?: string; contacts?: Contact[]; groups?: Group[]; held?: Address[]
  onOpen(alias: string): void; onAddApi(a: { name: string; routes: string }): Promise<void>
}) {
  const { ws, chain, contract: k } = p
  const api = isApi(k)
  const [resolved, setResolved] = useState<Resolved>()
  const [own, setOwn] = useState<string>()
  const [ev, setEv] = useState<{ list?: EventView[]; error?: string }>({})
  const loadEvents = (abi: Abi) => ws.events(chain.id, k.address, abi).then((list) => setEv({ list }), (e) => setEv({ error: readError(e, chain.name) }))
  useEffect(() => {
    if (api) return
    let live = true
    setOwn(undefined)
    ws.drafts().then((drafts) => {
      void ownRoutes(k, { drafts, marketUrl: p.market.url }).then((t) => { if (live) setOwn(t) })
      return resolveAbi(k, { drafts, compile: compileInWorker, marketUrl: p.market.url })
    })
      .then((r) => { if (!live) return; setResolved(r); if ('abi' in r) void loadEvents(r.abi) }, (e) => { if (live) setResolved({ error: text(e) }) })
    return () => { live = false }
  }, [ws, chain.id, k.address, k.recipe])
  const abi = resolved && 'abi' in resolved ? resolved.abi : undefined
  // a Sign in re-reads the events it stopped
  const signins = useContext(Ctx)?.signins
  useEffect(() => { if (signins && abi) void loadEvents(abi) }, [signins])
  const people = { contacts: p.contacts, groups: p.groups, held: p.held }
  return (
    <ContractDetail contract={k} chainName={chain.name} market={p.market} resolved={resolved} events={ev.list} eventsError={ev.error}
      onRead={(fn, args) => ws.read(chain.id, k.address, abi!, fn, args)}
      onWrite={async (fn, args) => { await ws.write(chain.id, k.address, abi!, fn, args); void loadEvents(abi!) }}>
      {api
        ? <ApiPage ws={ws} chain={chain} contract={k} origin={p.origin} me={p.me} {...people} />
        : <ApisCard apis={p.contracts && apisFor(k.address, p.contracts)} canAdd={p.canAddApi} name={apiName(k.name, (p.contracts ?? []).map((c) => c.name))}
            routes={own ?? (abi ? mappingText(defaultMapping(abi)) : '')} onOpen={p.onOpen} onAdd={p.onAddApi} />}
    </ContractDetail>
  )
}
