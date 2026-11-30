import { useState } from 'react'
import type { KeyInfo } from '@mychain/signer'
import { AddKeyForm, addKeyError, useKeyPicker } from '../identity/IdentityCard'
import { cancelled } from '../state'
import { Modal } from '../shell/Modal'
import { S } from '../theme'
import type { WalletOption } from '../wallets/SignWith'
import { keyGroupError } from './view'

const NAME_COPY: Record<string, string> = {
  'bad name': 'Use 1–32 lowercase letters, digits or dashes.',
  'name taken': 'That name is taken on this chain.',
  'admin only': "Only the chain's admin can create key groups.",
}

/**
 * New key group: its name, then its first key from any of `wallets` (or pasted), as Add key picks one; nothing is
 * created until both are given. `onCreate` rejects with the message to show.
 */
export function NewKeyGroupModal(p: {
  chain: string; wallets: WalletOption[]; onKeys(wallet: string): Promise<KeyInfo[]>
  onCreate(name: string, first: { raw: string; name: string; wallet: string }): Promise<void>; onClose(): void
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const first = useKeyPicker(p.wallets, p.onKeys, [], () => setError(''))
  const ok = !busy && name.trim() !== '' && first.wallet !== undefined && first.name !== '' && first.raw !== ''
  const create = () => {
    setBusy(true)
    setError('')
    p.onCreate(name.trim(), { raw: first.raw, name: first.name, wallet: first.wallet! })
      .catch((e) => { if (!cancelled(e)) setError(NAME_COPY[keyGroupError(e)] ?? addKeyError(e, keyGroupError)); setBusy(false) })
  }
  return (
    <Modal title="New key group" intro={`A group of keys on ${p.chain}, from any of your wallets. Start it with one key.`} error={error}
      confirmLabel="Create key group" canConfirm={ok} canClose={!busy} onConfirm={create} onClose={p.onClose}>
      <label style={S.label}>Group name
        <input type="text" autoFocus value={name} disabled={busy} onChange={(e) => { setName(e.target.value); setError('') }} placeholder="e.g. ops" style={S.input} />
      </label>
      <span style={{ fontSize: 14, fontWeight: 600 }}>First key</span>
      <AddKeyForm bare {...first.fields} canAdd={ok} onAdd={create} />
    </Modal>
  )
}
