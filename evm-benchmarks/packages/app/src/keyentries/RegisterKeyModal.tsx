import { useState } from 'react'
import type { Address } from 'viem'
import type { KeyEntryView } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import { AddKeyForm, addKeyError, useKeyPicker } from '../identity/IdentityCard'
import { cancelled } from '../state'
import { Modal } from '../shell/Modal'
import { FONT, S, short } from '../theme'
import type { WalletOption } from '../wallets/SignWith'
import { keyEntryError } from './view'

const useSubmit = () => {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const run = (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    fn().catch((e) => { if (!cancelled(e)) setError(addKeyError(e, keyEntryError)); setBusy(false) })
  }
  return { error, setError, busy, run }
}

/**
 * Register key: a key from one of `wallets` (read by `onKeys`, in the click) or a pasted address or 0x04 public key, its
 * name, and the wallet that holds it (as Add key picks one); keys already in `entries` aren't offered. `prefill`: a key to start
 * with, picked under `wallet` when that's known to hold it (a wallet that needs no popup), else pasted. `onRegister` rejects with the error.
 */
export function RegisterKeyModal(p: {
  chain: string; entries: KeyEntryView[]; wallets: WalletOption[]; onKeys(wallet: string): Promise<KeyInfo[]>
  onRegister(raw: string, name: string, wallet: string): Promise<void>; onClose(): void; prefill?: { key: Address; wallet?: string }
}) {
  const { error, setError, busy, run } = useSubmit()
  const pre = p.prefill
  const k = useKeyPicker(p.wallets, p.onKeys, p.entries, () => setError(''), pre?.key, pre && (pre.wallet ? { wallet: pre.wallet } : { paste: pre.key }))
  const ok = !busy && k.wallet !== undefined && k.name !== '' && k.raw !== ''
  const register = () => run(() => p.onRegister(k.raw, k.name, k.wallet!))
  return (
    <Modal title="Register key" intro={`Name a key on ${p.chain} and the wallet that holds it.`} error={error}
      confirmLabel="Register key" canConfirm={ok} canClose={!busy} onConfirm={register} onClose={p.onClose}>
      <AddKeyForm bare {...k.fields} canAdd={ok} onAdd={register} />
    </Modal>
  )
}

/** Edit an entry's name and wallet (one of `wallets`, or the id it has). `onSave` rejects with the error. */
export function EditKeyModal(p: { entry: KeyEntryView; wallets: WalletOption[]; onSave(key: Address, name: string, wallet: string): Promise<void>; onClose(): void }) {
  const { error, setError, busy, run } = useSubmit()
  const [name, setName] = useState(p.entry.name)
  const [wallet, setWallet] = useState(p.entry.walletId || p.wallets[0]?.id || '')
  const options = p.wallets.some((w) => w.id === wallet) ? p.wallets : [...p.wallets, { id: wallet, label: wallet }]
  const ok = !busy && name.trim() !== '' && wallet !== ''
  return (
    <Modal title="Edit key" intro={`The name and wallet of ${short(p.entry.key)}.`} error={error}
      confirmLabel="Save" canConfirm={ok} canClose={!busy} onConfirm={() => run(() => p.onSave(p.entry.key, name.trim(), wallet))} onClose={p.onClose}>
      <span title={p.entry.key} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{p.entry.key}</span>
      <label style={S.label}>Name
        <input type="text" autoFocus value={name} disabled={busy} onChange={(e) => { setName(e.target.value); setError('') }} style={S.input} />
      </label>
      <label style={S.label}>Wallet
        <select value={wallet} disabled={busy} onChange={(e) => { setWallet(e.target.value); setError('') }} style={S.input}>
          {options.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
        </select>
      </label>
    </Modal>
  )
}
