import { useEffect, useState } from 'react'
import type { Address, Hex } from 'viem'
import { checkSignature, type PendingAction } from '@evmb/workspace'
import { Modal } from '../shell/Modal'
import { C, FONT, R, S, short } from '../theme'
import { small, useRun } from './IdentityCard'

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
const quote = (json: string) => `'${json.replaceAll("'", "'\\''")}'`
export const castScript = (json: string) => `cast wallet sign --data ${quote(json)} --interactive`
export const bunScript = (json: string) =>
  `KEY=0x… bun -e "import { privateKeyToAccount } from 'viem/accounts'; console.log(await privateKeyToAccount(process.env.KEY).signTypedData(JSON.parse(process.argv[1])))" ${quote(json)}`

/** What to show for a pasted signature: '' when it's `p.by`'s (or nothing is pasted yet). */
export const sigError = async (p: PendingAction, raw: string) =>
  raw.trim() === '' || await checkSignature(p, raw.trim() as Hex) ? '' : `That signature isn’t from ${short(p.by)}.`

/** Send the pasted signature (`raw`, trimmed) with `send`, once it checks; else throw the message to show. */
export async function submitPasted(p: PendingAction, raw: string, send: (sig: Hex) => Promise<void>) {
  const error = await sigError(p, raw) || (raw.trim() === '' ? 'Paste the signature.' : '')
  if (error) throw new Error(error)
  await send(raw.trim() as Hex)
}

export type Signer<K extends { key: Address } = { key: Address; name: string }> = K & { held: boolean }
/** Who can sign for a chain's `me` (its `keys`): those this browser holds (`me` first), then, when `groupAdmin`, the others. */
export function signers<K extends { key: Address }>(keys: K[], held: Address[], me?: Address, groupAdmin?: boolean): Signer<K>[] {
  const has = (a: Address) => same(a, me) || held.some((h) => same(h, a))
  const mine = keys.filter((k) => has(k.key)).sort((a, b) => Number(same(b.key, me)) - Number(same(a.key, me)))
  return [...mine, ...(groupAdmin ? keys.filter((k) => !has(k.key)) : [])].map((k) => ({ ...k, held: has(k.key) }))
}

/** The "Sign with" choice, when there is one (two or more `options`). */
export function SignWith(p: { options: Signer<{ key: Address; name?: string }>[]; value?: Address; disabled?: boolean; onChange(key: Address): void }) {
  if (p.options.length < 2) return null
  return (
    <label style={{ ...S.label, flexDirection: 'row', alignItems: 'center', gap: 8 }}>Sign with
      <select value={p.value} disabled={p.disabled} onChange={(e) => p.onChange(e.target.value as Address)} style={{ ...S.input, minHeight: 36, fontSize: 13 }}>
        {p.options.map((o) => <option key={o.key} value={o.key}>{[o.name, short(o.key), !o.held && 'sign outside'].filter(Boolean).join(' · ')}</option>)}
      </select>
    </label>
  )
}

/** Whether an action's result `r` is a PendingAction (nothing was sent), not void or another result (e.g. an IdentityView). */
export const isPending = (r: unknown): r is PendingAction => typeof r === 'object' && r !== null && 'typedData' in r && 'json' in r

/** `r`'s PendingAction goes to `open`; nothing to sign (a held key sent it): `done`. */
export async function settle(r: Promise<PendingAction | void>, open: (p: PendingAction) => void, done = () => {}) {
  const p = await r
  if (isPending(p)) open(p)
  else done()
}

/** `sign(r, done)`: a PendingAction from `r` opens `dialog`, whose Submit sends it with `onSubmitSigned`; `done` runs once it's sent. */
export function useSign(onSubmitSigned?: (p: PendingAction, sig: Hex) => Promise<void>) {
  const [open, setOpen] = useState<{ p: PendingAction; done(): void }>()
  const sign = (r: Promise<PendingAction | void>, done = () => {}) => settle(r, (p) => {
    if (!onSubmitSigned) throw new Error('Sign with a key this browser holds.')
    setOpen({ p, done })
  }, done)
  const dialog = open && onSubmitSigned && <SignDialog action={open.p} onClose={() => setOpen(undefined)}
    onSubmit={async (sig) => { await onSubmitSigned(open.p, sig); setOpen(undefined); open.done() }} />
  return { sign, dialog }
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
 * An action for a key this browser doesn't hold (`action.by`): its typed data and two scripts to sign it outside, each with
 * Copy, and a field for the signature, checked locally before Submit. `onSubmit` rejects with the message to show (`expired`, `nonce used`).
 */
export function SignDialog(p: { action: PendingAction; onSubmit(sig: Hex): Promise<void>; onClose(): void }) {
  const a = p.action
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
