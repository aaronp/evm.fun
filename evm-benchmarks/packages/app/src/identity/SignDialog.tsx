import { useEffect, useState } from 'react'
import { getTypesForEIP712Domain, type Address, type Hex, type TypedDataDefinition } from 'viem'
import type { Payload } from '@mychain/signer'
import { checkSignature, type PendingAction } from '@evmb/workspace'
import { Modal } from '../shell/Modal'
import { C, FONT, R, S, short } from '../theme'
import { small, useRun } from './IdentityCard'

const quote = (json: string) => `'${json.replaceAll("'", "'\\''")}'`
export const castScript = (json: string) => `cast wallet sign --data ${quote(json)} --interactive`
export const bunScript = (json: string) =>
  `KEY=0x… bun -e "import { privateKeyToAccount } from 'viem/accounts'; console.log(await privateKeyToAccount(process.env.KEY).signTypedData(JSON.parse(process.argv[1])))" ${quote(json)}`

/** `p` for `by` to sign: its typed data, and as JSON with `EIP712Domain` added (cast needs it). */
export type ToSign = Pick<PendingAction, 'by' | 'purpose' | 'typedData' | 'json'>
export function toSign(by: Address, p: Payload, purpose: string): ToSign {
  const td = p.typedData
  return { by, purpose, typedData: td as TypedDataDefinition, json: JSON.stringify({ ...td, types: { EIP712Domain: getTypesForEIP712Domain({ domain: td.domain }), ...td.types } }) }
}

/** What to show for a pasted signature: '' when it's `p.by`'s (or nothing is pasted yet). */
export const sigError = async (p: ToSign, raw: string) =>
  // checkSignature reads only `by` and `typedData`
  raw.trim() === '' || await checkSignature(p as PendingAction, raw.trim() as Hex) ? '' : `That signature isn’t from ${short(p.by)}.`

/** Send the pasted signature (`raw`, trimmed) with `send`, once it checks; else throw the message to show. */
export async function submitPasted(p: ToSign, raw: string, send: (sig: Hex) => Promise<void>) {
  const error = await sigError(p, raw) || (raw.trim() === '' ? 'Paste the signature.' : '')
  if (error) throw new Error(error)
  await send(raw.trim() as Hex)
}

const copy = (s: string) => { navigator.clipboard?.writeText(s).catch(() => {}) } // else: the text stays selectable
const block = (label: string, shown: string, copied = shown) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <span style={{ fontSize: 13, fontWeight: 500, color: C.text }}>{label}</span>
      <button type="button" onClick={() => copy(copied)} aria-label={`Copy ${label}`} className="hov" style={small(true)}>Copy</button>
    </div>
    <pre style={{ margin: 0, maxHeight: 160, overflow: 'auto', padding: 12, borderRadius: R.md, background: C.bg, border: `1px solid ${C.border}`, fontFamily: FONT.mono, fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{shown}</pre>
  </div>
)

/**
 * The copy-and-paste wallet's signing: `payload` for `by` to sign outside this browser, its typed data and two scripts,
 * each with Copy, and a field for the signature, checked as `by`'s before Submit. `onSubmit` rejects with the message to show.
 */
export function SignDialog(p: { payload: Payload; by: Address; purpose: string; onSubmit(sig: Hex): Promise<void>; onClose(): void }) {
  const [a] = useState(() => toSign(p.by, p.payload, p.purpose))
  const [raw, setRaw] = useState('')
  const [checked, setChecked] = useState({ raw: '', error: '' })
  const { busy, error, setError, run } = useRun()
  useEffect(() => {
    let live = true
    sigError(a, raw).then((error) => { if (live) setChecked({ raw, error }) })
    return () => { live = false }
  }, [a, raw])
  const ok = !busy && raw.trim() !== '' && checked.raw === raw && !checked.error
  return (
    <Modal title={a.purpose} intro={`Sign it with ${short(a.by)} outside this browser, then paste the signature.`}
      confirmLabel="Submit" canConfirm={ok} canClose={!busy} error={(checked.raw === raw && checked.error) || error}
      onConfirm={() => run(() => submitPasted(a, raw, p.onSubmit))} onClose={p.onClose}>
      {block('Typed data', JSON.stringify(JSON.parse(a.json), null, 2), a.json)}
      {block('Foundry', castScript(a.json))}
      {block('Bun', bunScript(a.json))}
      <label style={S.label}>Signature
        <input type="text" value={raw} disabled={busy} onChange={(e) => { setRaw(e.target.value); setError('') }} placeholder="0x…" spellCheck={false}
          style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }} />
      </label>
    </Modal>
  )
}
