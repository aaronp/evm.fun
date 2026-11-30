import { useEffect, useRef, useState } from 'react'
import type { Abi, AbiParameter } from 'viem'
import type { EditorView } from 'codemirror'
import { compileInWorker, type CompileResult } from '@evmb/solc'
import { defaultMapping, formatRecipe, mappingText, parseMapping, sha256Hex, type ChainRecord, type ContractView, type Draft, type Install } from '@evmb/workspace'
import { cancelled, text } from '../state'
import { C, FONT, R, S } from '../theme'
import { AbiForm, parseArgs } from './AbiForm'
import { defaultName } from './catalogue'
import { jumpTo, mountEditor } from './editor'

type Compiled = { source: string; result: CompileResult }

/**
 * A draft in the Solidity editor: Compile (saves the draft first), errors by line, the contract to deploy, its
 * constructor inputs and `Name on this chain`, then `Deploy to <chain>` with a `draft:` recipe of the compiled source.
 * A Routes tab beside the source: the draft's routes, or until edited the default mapping of the last compile.
 * `initialResult`: a compile result for the draft's source as given (tests render without a worker).
 */
export function EditorPage(p: {
  chain: ChainRecord; installed: ContractView[]; canInstall?: boolean; denied?: string; draft: Draft; initialResult?: CompileResult
  compile?: (source: string, file: string) => Promise<CompileResult>
  onSave(d: { id: string; name: string; source: string; from?: string; routes?: string }): Promise<Draft>; onInstall(c: Install): Promise<void>; onBack(): void
}) {
  const [source, setSource] = useState(p.draft.source)
  const [routes, setRoutes] = useState(p.draft.routes)
  const [tab, setTab] = useState<'source' | 'routes'>('source')
  const [compiled, setCompiled] = useState<Compiled | undefined>(p.initialResult && { source: p.draft.source, result: p.initialResult })
  const [pick, setPick] = useState<string>()
  const [values, setValues] = useState<string[]>([])
  const [name, setName] = useState(() => defaultName(p.draft.name, p.installed.map((c) => c.name)))
  const [busy, setBusy] = useState<'compile' | 'save' | 'deploy'>()
  const [err, setErr] = useState<string>()
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>()
  useEffect(() => {
    const v = mountEditor(host.current!, source, setSource)
    view.current = v
    return () => v.destroy()
  }, [])

  const result = compiled?.result
  const failed = !!result?.errors.some((e) => e.severity === 'error')
  const contracts = failed ? [] : result?.contracts ?? []
  const contract = contracts.find((c) => c.name === pick) ?? contracts.at(-1)
  const inputs: readonly AbiParameter[] = (contract?.abi.find((x) => x.type === 'constructor') as { inputs?: AbiParameter[] } | undefined)?.inputs ?? []
  const current = compiled?.source === source
  const reason = p.canInstall === false ? p.denied ?? `You don’t have Deploy permission on ${p.chain.name}.` : undefined
  const canDeploy = p.canInstall === true && !!contract && current && !busy
  const save = () => p.onSave({ id: p.draft.id, name: p.draft.name, source, ...(p.draft.from && { from: p.draft.from }), ...(routes !== undefined && { routes }) })
  const routesText = routes ?? (contract ? mappingText(defaultMapping(contract.abi as Abi)) : '')
  let badRoutes = ''
  if (routesText.trim()) try { parseMapping(routesText) } catch (e) { badRoutes = (e as Error).message }
  const tabStyle = (on: boolean) => ({ padding: '6px 2px', border: 0, borderBottom: `2px solid ${on ? C.accent : 'transparent'}`, background: 'none', font: 'inherit', fontFamily: FONT.mono, fontSize: 13, fontWeight: on ? 600 : 400, color: on ? C.ink : C.muted, cursor: 'pointer' })

  const act = (kind: 'compile' | 'save' | 'deploy', go: () => Promise<void>) => async () => {
    setErr(undefined)
    setBusy(kind)
    try { await go() } catch (e) { if (!cancelled(e)) setErr(text(e)) } finally { setBusy(undefined) }
  }
  const compile = act('compile', async () => {
    const src = source
    await save()
    let r: CompileResult
    try { r = await (p.compile ?? compileInWorker)(src, 'Contract.sol') } catch (e) { r = { contracts: [], errors: [{ severity: 'error', message: `Compiler failed: ${text(e)}` }] } }
    setCompiled({ source: src, result: r })
  })
  const deploy = act('deploy', async () => {
    if (!contract || !compiled) return
    const parsed = parseArgs(inputs, values)
    if ('error' in parsed) throw new Error(parsed.error)
    // the stored draft is what the recipe's sha256 names (deploy needs source === compiled.source)
    await save()
    const recipe = formatRecipe({ kind: 'draft', id: p.draft.id, contract: contract.name, sha256: await sha256Hex(compiled.source) })
    await p.onInstall({ name, abi: contract.abi as Abi, bytecode: contract.bytecode, args: parsed.args, recipe })
  })

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button type="button" onClick={p.onBack} style={S.secondary()}>Back</button>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: '1 1 240px', minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, overflowWrap: 'anywhere' }}>{p.draft.name}</h2>
          <span style={{ fontSize: 13, color: C.muted }}>To {p.chain.name}</span>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 20 }}>
        <section aria-label="Source" style={{ flex: '999 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ overflow: 'hidden', background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: 12 }}>
              <div role="tablist" style={{ marginRight: 'auto', display: 'flex', gap: 16 }}>
                <button type="button" role="tab" aria-selected={tab === 'source'} onClick={() => setTab('source')} style={tabStyle(tab === 'source')}>Contract.sol</button>
                <button type="button" role="tab" aria-selected={tab === 'routes'} onClick={() => setTab('routes')} style={tabStyle(tab === 'routes')}>Routes</button>
              </div>
              <button type="button" onClick={act('save', async () => { await save() })} disabled={!!busy} style={S.secondary(!busy)}>Save draft</button>
              <button type="button" onClick={compile} disabled={!!busy} aria-busy={busy === 'compile' ? 'true' : undefined} style={S.primary(!busy)}>Compile</button>
            </div>
            {busy === 'compile' && <p style={{ margin: 0, padding: '0 12px 12px', fontSize: 12, color: C.muted }}>The first compile loads the compiler (~10 MB).</p>}
            <div ref={host} hidden={tab !== 'source'} style={{ height: 420, overflow: 'auto', borderTop: `1px solid ${C.border}` }} />
            <div hidden={tab !== 'routes'} style={{ borderTop: `1px solid ${C.border}` }}>
              <textarea aria-label="Routes" value={routesText} disabled={!!busy} spellCheck={false} onChange={(e) => setRoutes(e.target.value)} placeholder="Compile to start from the contract’s view functions."
                style={{ display: 'block', boxSizing: 'border-box', width: '100%', height: 420, padding: 12, border: 0, outline: 'none', resize: 'none', fontFamily: FONT.mono, fontSize: 13, color: C.ink }} />
              {badRoutes && <p role="alert" style={{ margin: 0, padding: '0 12px 12px', fontSize: 13, color: C.error, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{badRoutes}</p>}
            </div>
          </div>
          {!!result?.errors.length && (
            <ul aria-label="Compiler messages" style={{ margin: 0, padding: 14, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: R.lg, fontSize: 13 }}>
              {result.errors.map((e, i) => (
                <li key={i} style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, color: e.severity === 'error' ? C.error : C.warn }}>{e.severity}</span>
                  {e.line !== undefined && (
                    <button type="button" onClick={() => view.current && jumpTo(view.current, e.line!)} style={{ padding: 0, border: 0, background: 'none', font: 'inherit', color: C.accent, textDecoration: 'underline', cursor: 'pointer' }}>line {e.line}</button>
                  )}
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', fontFamily: FONT.mono, fontSize: 12 }}>{e.message}</span>
                </li>
              ))}
            </ul>
          )}
          {result && !failed && !result.contracts.length && <p style={{ margin: 0, fontSize: 13, color: C.muted }}>No deployable contract in this file.</p>}
        </section>
        <aside aria-label="Deploy" style={{ flex: '1 1 300px', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 16, padding: 22, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 16 }}>
          {contracts.length > 1 && (
            <label style={S.label}>Contract
              <select aria-label="Contract" value={contract!.name} disabled={!!busy} onChange={(e) => { setPick(e.target.value); setValues([]) }} style={S.input}>
                {contracts.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </label>
          )}
          <AbiForm inputs={inputs} values={values} disabled={!!busy} onChange={setValues} />
          <label style={S.label}>Name on this chain
            <input type="text" value={name} disabled={!!busy} spellCheck={false} onChange={(e) => setName(e.target.value)} style={S.input} />
          </label>
          {compiled && !current && <p style={{ margin: 0, fontSize: 13, color: C.muted }}>The source changed since the last compile.</p>}
          {err && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{err}</p>}
          {reason && <p style={{ margin: 0, fontSize: 13, color: C.warn }}>{reason}</p>}
          <button type="button" onClick={deploy} disabled={!canDeploy} aria-busy={busy === 'deploy' ? 'true' : undefined} style={S.primary(canDeploy)}>Deploy to {p.chain.name}</button>
        </aside>
      </div>
    </div>
  )
}
