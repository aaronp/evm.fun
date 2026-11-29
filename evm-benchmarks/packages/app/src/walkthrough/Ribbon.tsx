// The walkthrough above the page (modelled on the benchmarks ribbon): the steps, the current one's text and check,
// Back / Check again / Next. Next is enabled only once the check passes; a failing check is re-run every 2 s, and
// `?auto=5s` presses Next that long after it passes.
import { useEffect, useState } from 'react'
import type { Address } from 'viem'
import type { Workspace } from '@evmb/workspace'
import type { Wallets } from '@mychain/signer'
import { cancelled } from '../state'
import { C, FONT, R, S } from '../theme'
import { advance, parseAuto } from './engine'
import type { Go, Walkthrough } from './types'

const RECHECK = 2000

export function Ribbon(p: { walkthroughs: Walkthrough[]; ws?: Workspace; wallets: Wallets; me?: Address; onGo(g: Go): void; onExit(): void }) {
  const [auto] = useState(() => parseAuto(new URLSearchParams(globalThis.location?.search).get('auto')))
  const [w, setW] = useState<Walkthrough>()
  const [i, setI] = useState(0)
  const [finished, setFinished] = useState(false)
  // values carried between steps; a fresh one per start
  const [state, setState] = useState<Record<string, string>>({})
  const [result, setResult] = useState<{ step: string; pass: boolean; why: string }>()
  const [checks, setChecks] = useState(0)
  const step = w?.steps[i]
  const shown = result?.step === step?.id ? result : undefined
  const pass = !!shown?.pass

  // check the step against fresh state: on opening it, on Check again, after a key switch, and every 2 s while failing
  useEffect(() => {
    if (!step || finished) return
    let live = true, t: ReturnType<typeof setTimeout> | undefined
    const ws = p.ws
    ;(ws ? step.check({ ws, wallets: p.wallets, me: p.me, state }) : Promise.resolve({ pass: false, why: 'Opening the workspace…' }))
      .catch((e) => ({ pass: false, why: e instanceof Error ? e.message : String(e), stop: cancelled(e) }))
      .then((r) => {
        if (!live) return
        // a cancelled passphrase prompt isn't asked again on its own
        const stop = 'stop' in r && r.stop
        setResult({ step: step.id, pass: r.pass, why: stop ? 'Cancelled. Press Check again.' : r.why })
        if (!r.pass && !stop) t = setTimeout(() => setChecks((n) => n + 1), RECHECK)
      })
    return () => { live = false; clearTimeout(t) }
  }, [step, finished, p.ws, p.wallets, p.me, state, checks])

  const open = (wt: Walkthrough, n: number) => {
    setI(n)
    const g = wt.steps[n]!.go
    if (g) p.onGo(g)
  }
  const start = (wt: Walkthrough) => { setW(wt); setState({}); setResult(undefined); setFinished(false); open(wt, 0) }
  const next = () => {
    if (!w || !pass) return
    if (i === w.steps.length - 1) return setFinished(true)
    open(w, advance(w, i, { pass }))
  }

  useEffect(() => {
    if (!auto || !pass || finished) return
    const t = setTimeout(next, auto)
    return () => clearTimeout(t)
  }, [pass, i, finished]) // eslint-disable-line react-hooks/exhaustive-deps

  const small = { ...S.secondary(), minHeight: 36, padding: '0 14px', fontSize: 13 }
  return (
    <section aria-label="Walkthrough" style={{ flex: 'none', maxHeight: '45vh', overflowY: 'auto', margin: '12px 20px 0', padding: 16, border: `2px solid ${C.accent}`, borderRadius: R.lg, background: C.accentSoft, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 14 }}>
        <span style={{ borderRadius: R.pill, background: C.accent, color: '#FFFFFF', padding: '2px 8px', fontSize: 11, fontWeight: 600, letterSpacing: '.1em', textTransform: 'uppercase' }}>Walkthrough</span>
        {w ? <><span style={{ fontWeight: 600, color: C.ink }}>{w.title}</span><span style={{ color: C.muted }}>· Step {i + 1} of {w.steps.length}</span></> : <span style={{ fontWeight: 600, color: C.ink }}>Walkthroughs</span>}
        <button type="button" className="hov" onClick={p.onExit} style={{ ...small, marginLeft: 'auto' }}>Exit</button>
      </header>

      {!w || !step ? (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {p.walkthroughs.map((x) => (
            <li key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ flex: 1, fontSize: 14 }}><strong style={{ color: C.ink }}>{x.title}</strong> <span style={{ color: C.muted }}>{x.summary}</span></span>
              <button type="button" onClick={() => start(x)} style={{ ...S.primary(true), minHeight: 36 }}>Start</button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', gap: 12, overflowX: 'auto' }}>
            {w.steps.map((s, n) => {
              const current = n === i && !finished, done = n < i || finished
              return (
                <li key={s.id} aria-current={current ? 'step' : undefined} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 140, flex: 'none' }}>
                  <span aria-hidden="true" style={{ flex: 'none', width: 24, height: 24, borderRadius: R.pill, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 600, border: `1px solid ${current ? C.accent : done ? C.dotDeployed : C.field}`, background: current ? C.accent : 'transparent', color: current ? '#FFFFFF' : done ? C.dotDeployed : C.muted }}>
                    {done ? '✓' : current ? '▶' : n + 1}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 500, color: current ? C.ink : C.text, maxWidth: 160 }}>{s.title}</span>
                </li>
              )
            })}
          </ol>
          {finished ? <p style={{ margin: 0, fontSize: 14, color: C.ink }}>Done: every step passed.</p> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontFamily: FONT.mono, fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: C.accent }}>Step {i + 1}</span>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: C.ink }}>{step.title}</h2>
              <p style={{ margin: 0, fontSize: 14, color: C.text }}>{step.text}</p>
              <p role="status" style={{ margin: 0, fontSize: 14, fontWeight: 500, color: !shown ? C.muted : pass ? '#067647' : C.error }}>
                {!shown ? 'Checking…' : `${pass ? '✓' : '✗'} ${shown.why}`}
              </p>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
            <button type="button" className="hov" disabled={i === 0 && !finished} onClick={() => { setFinished(false); open(w, finished ? i : i - 1) }} style={small}>Back</button>
            {!finished && <button type="button" className="hov" onClick={() => setChecks((n) => n + 1)} style={small}>Check again</button>}
            {!finished && <button type="button" disabled={!pass} onClick={next} style={{ ...S.primary(pass), minHeight: 36, marginLeft: 'auto' }}>{i === w.steps.length - 1 ? 'Finish' : 'Next'}</button>}
          </div>
        </>
      )}
    </section>
  )
}
