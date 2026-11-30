// A contract's panels, by its resolved ABI: Read & write, Events, ABI (the app view shows them from its gear).
import { useState } from 'react'
import type { AbiFunction } from 'viem'
import { parseRecipe, type ContractView, type EventView } from '@evmb/workspace'
import type { Market } from '../apps/kinds'
import { Stopped } from '../identity/IdentityCard'
import { cancelled, text } from '../state'
import { AbiForm, parseArgs } from '../studio/AbiForm'
import type { Resolved } from '../studio/resolve'
import { C, FONT, R, S } from '../theme'
import { card } from './view'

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

const muted = (t: string) => <p style={{ margin: 0, fontSize: 14, color: C.muted }}>{t}</p>
/** why `resolved` gives no functions (its copy), or nothing */
export const unresolved = (r?: Resolved) => r && ('changed' in r ? note('The source has changed since this contract was deployed, so its functions can’t be shown.')
  : 'missing' in r ? note('This contract’s source isn’t available in this browser.')
  : 'error' in r ? alert(r.error)
  : 'none' in r ? muted('This contract has no recipe, so its functions can’t be shown.') : undefined)

/** Read & write: by the `resolved` ABI, Read (view and pure functions) and Write (nonpayable), or why they can't be shown. */
export function ReadWritePanel(p: { resolved?: Resolved; onRead?(fn: string, args: unknown[]): Promise<unknown>; onWrite?(fn: string, args: unknown[]): Promise<void> }) {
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
  return <>
    {unresolved(p.resolved)}
    {abi && <>
      {list('Read', 'Call', fns.filter((f) => f.stateMutability === 'view' || f.stateMutability === 'pure'), p.onRead)}
      {list('Write', 'Send', fns.filter((f) => f.stateMutability === 'nonpayable'), p.onWrite)}
    </>}
  </>
}

/** Events: decoded name, args and block, newest first as given; `error` when the read stopped; why not, when `resolved` has no ABI. */
export function EventsPanel(p: { events?: EventView[]; error?: string; resolved?: Resolved }) {
  return (
    <section aria-label="Events" style={card}>
      {h3('Events')}
      {p.resolved && !('abi' in p.resolved) ? unresolved(p.resolved) : p.error ? <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, overflowWrap: 'anywhere' }}><Stopped t={p.error} /></p> : p.events && (p.events.length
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
        : muted('No events yet'))}
    </section>
  )
}

/** ABI: the Aliases entry (name, address, recipe with its market source as a link, params), then the `resolved` ABI as JSON. */
export function AbiPanel(p: { contract: ContractView; market?: Market; resolved?: Resolved }) {
  const k = p.contract
  const src = sourceUrl(k.recipe, p.market)
  const field = (label: string, value: string, mono = false) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <dt style={{ fontSize: 13, fontWeight: 500, color: C.muted }}>{label}</dt>
      <dd style={{ margin: 0, fontSize: 14, color: C.ink, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', ...(mono && { fontFamily: FONT.mono }) }}>{value}</dd>
    </div>
  )
  return <>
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
    {p.resolved && 'abi' in p.resolved
      ? <section aria-label="ABI" style={card}>{h3('ABI')}<pre style={{ margin: 0, fontFamily: FONT.mono, fontSize: 12, color: C.text, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(p.resolved.abi, null, 2)}</pre></section>
      : unresolved(p.resolved)}
  </>
}
