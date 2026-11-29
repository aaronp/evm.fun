// The copy-and-paste wallet's two dialogs, shown once at App level: which key signs, then the paste.
import { useState } from 'react'
import type { Address, Hex } from 'viem'
import type { GrantRequest, Payload } from '@mychain/signer'
import { SignDialog } from '../identity/SignDialog'
import { Modal } from '../shell/Modal'
import { C, FONT, short } from '../theme'

/** What the manual wallet is waiting on (`id`: each ask's own, so its dialog starts fresh); `answer` undefined: the user closed the dialog. */
export type WalletAsk = { id: number } & (
  | { kind: 'choose'; r: GrantRequest; answer(key?: Address): void }
  | { kind: 'paste'; key: Address; payload: Payload; purpose: string; answer(sig?: Hex): void })

const check = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.ink } as const

/** The chooser over `r.keys` (named by `name` where the app knows them), first preselected. */
export function ChooseKey(p: { r: GrantRequest; name?(a: Address): string | undefined; onChoose(key: Address): void; onClose(): void }) {
  const [key, setKey] = useState(p.r.keys[0])
  return (
    <Modal title={p.r.purpose} intro="Sign with which key? You’ll sign outside this browser and paste the signature."
      confirmLabel="Continue" canConfirm={!!key} onConfirm={() => key && p.onChoose(key)} onClose={p.onClose}>
      <fieldset style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: 0, padding: 0, border: 0 }}>
        <legend style={{ padding: 0, marginBottom: 8, fontSize: 13, fontWeight: 500, color: C.text }}>Sign with</legend>
        {p.r.keys.map((k) => (
          <label key={k} style={check}>
            <input type="radio" name="sign-with" value={k} checked={k === key} onChange={() => setKey(k)} />
            {p.name?.(k) && <span>{p.name(k)}</span>}
            <span title={k} style={{ fontFamily: FONT.mono, fontSize: 13, color: C.muted }}>{short(k)}</span>
          </label>
        ))}
      </fieldset>
    </Modal>
  )
}

export function WalletPrompt(p: { ask?: WalletAsk; name?(a: Address): string | undefined }) {
  const a = p.ask
  if (!a) return null
  return a.kind === 'choose'
    ? <ChooseKey key={a.id} r={a.r} name={p.name} onChoose={a.answer} onClose={() => a.answer()} />
    : <SignDialog key={a.id} payload={a.payload} by={a.key} purpose={a.purpose} onSubmit={async (sig) => a.answer(sig)} onClose={() => a.answer()} />
}
