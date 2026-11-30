// + Install: one dialog for every kind — its name, its params (or a marketplace contract's constructor inputs), then install.
import { useEffect, useState } from 'react'
import type { AbiParameter } from 'viem'
import type { ChainRecord, ContractView } from '@evmb/workspace'
import { Modal } from '../shell/Modal'
import { cancelled, text, useApp } from '../state'
import { AbiForm, parseArgs } from '../studio/AbiForm'
import { defaultName } from '../studio/catalogue'
import { build, type Built } from '../studio/DeployPage'
import { FONT, S } from '../theme'
import type { Kind, Market } from './kinds'

/**
 * Install `kind` on `chain`: the name (a single's is fixed, so not asked), the kind's params (a `pick` is a required
 * choice of `installed`), and `kind.install`; a kind without one (a marketplace entry) is compiled and its constructor
 * asked for, then `ws.install`. `onDone` gets the installed name.
 */
export function InstallDialog(p: { kind: Kind; chain: ChainRecord; installed: ContractView[]; market: Market; onDone(name: string): void; onClose(): void }) {
  const s = useApp()
  const k = p.kind
  const [params] = useState(() => k.params?.({ chain: p.chain, installed: p.installed, me: s.me }) ?? [])
  const [values, setValues] = useState(() => Object.fromEntries(params.map((x) => [x.name, x.value])))
  const [name, setName] = useState(() => defaultName(k.id, p.installed.map((c) => c.name)))
  const [args, setArgs] = useState<string[]>([])
  const [built, setBuilt] = useState<Built | { error: string }>()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (k.install) return
    let live = true
    build(k, p.market.url).then((b) => { if (live) setBuilt(b) }, (e) => { if (live) setBuilt({ error: text(e) }) })
    return () => { live = false }
  }, [])
  const ready = built && 'abi' in built ? built : undefined
  const inputs: readonly AbiParameter[] = (ready?.abi.find((x) => x.type === 'constructor') as { inputs?: AbiParameter[] } | undefined)?.inputs ?? []
  const ok = !busy && (!!k.alias || !!name.trim()) && params.every((x) => !x.pick || !!values[x.name]) && (!!k.install || !!ready)

  const submit = async () => {
    const ws = s.workspace!
    setErr('')
    setBusy(true)
    try {
      if (k.install) await k.install(ws, p.chain, { name: name.trim(), values, marketUrl: p.market.url })
      else {
        const parsed = parseArgs(inputs, args)
        if ('error' in parsed) throw new Error(parsed.error)
        await ws.install(p.chain.id, { name: name.trim(), abi: ready!.abi, bytecode: ready!.bytecode, args: parsed.args, recipe: ready!.recipe })
      }
      p.onDone(k.alias ?? name.trim())
    } catch (e) {
      if (!cancelled(e)) setErr(text(e))
    } finally { setBusy(false) }
  }
  const set = (n: string, v: string) => setValues((x) => ({ ...x, [n]: v }))

  return (
    <Modal title={`Install ${k.name}`} intro={k.desc} error={err || (built && 'error' in built ? built.error : '')}
      confirmLabel={busy ? 'Installing…' : 'Install'} canConfirm={ok} onConfirm={submit} onClose={p.onClose} canClose={!busy}>
      {!k.alias && <label style={S.label}>Name on this chain
        <input type="text" value={name} disabled={busy} spellCheck={false} onChange={(e) => setName(e.target.value)} style={S.input} />
      </label>}
      {params.map((x) => (
        <label key={x.name} style={S.label}>{x.label}
          {x.pick
            ? <select value={values[x.name] ?? ''} disabled={busy} onChange={(e) => set(x.name, e.target.value)} style={S.input}>
                <option value="">Choose a contract…</option>
                {p.installed.filter(x.pick).map((c) => <option key={c.name} value={c.address}>{c.name}</option>)}
              </select>
            : x.rows
            ? <textarea value={values[x.name] ?? ''} disabled={busy} spellCheck={false} rows={x.rows} placeholder={x.hint} onChange={(e) => set(x.name, e.target.value)} style={{ ...S.input, padding: 12, fontFamily: FONT.mono, fontSize: 13, resize: 'vertical' }} />
            : <input type="text" value={values[x.name] ?? ''} disabled={busy} spellCheck={false} placeholder={x.hint} onChange={(e) => set(x.name, e.target.value)} style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }} />}
        </label>
      ))}
      {!k.install && (ready ? <AbiForm inputs={inputs} values={args} disabled={busy} onChange={setArgs} /> : !built && <span style={S.label}>Compiling…</span>)}
    </Modal>
  )
}
