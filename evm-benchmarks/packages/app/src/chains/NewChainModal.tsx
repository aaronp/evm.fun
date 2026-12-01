import { useState } from 'react'
import type { Address } from 'viem'
import type { ChainRecord } from '@evmb/workspace'
import type { KeyInfo } from '@mychain/signer'
import type { Mechanism } from '@evmb/keys'
import { GenerateButton } from '../keys/GenerateButton'
import { useKeyPicker } from '../identity/IdentityCard'
import { cancelled } from '../state'
import type { WalletOption } from '../wallets/SignWith'
import type { KeyPick } from '../keys/current'
import { Modal } from '../shell/Modal'
import { FONT, S, short } from '../theme'
import { checkChainName } from './view'

export type Gov = { wallet: string; key: Address; name: string }
/** The governor chosen: the picked `key` under `wallet`, named `name` (trimmed). */
export const govChoice = (wallet: string, key: string, name: string): Gov => ({ wallet, key: key as Address, name: name.trim() })

/**
 * The prototype's "New chain" modal. `onCreate` undefined: the workspace isn't open yet. Governed by: a key one of `wallets`
 * holds (read by `onKeys`, in the click), the current key preselected (a `popup` wallet's other keys are read once it is
 * picked again, in that click), else the first wallet's first key, and its name (the wallet's label until edited).
 * `＋ New key` for a wallet in `generators`: `onNewKey` makes one there (the protection picked in its split button, remembered), then it's re-read and selected;
 * a cancelled prompt leaves the choice as it was.
 */
export function NewChainModal(p: {
  chains: ChainRecord[]; wallets: WalletOption[]; current?: KeyPick; popup?(wallet: string): boolean; onKeys(wallet: string): Promise<KeyInfo[]>
  generators?: string[]; onNewKey?(wallet: string): Promise<Address>
  /** the remembered protection for ＋ New key, and its setter (the split button's menu) */
  protection?: { value: Mechanism; onChange(m: Mechanism): void }
  onCreate?(name: string, desc: string, gov: Gov): Promise<void>; onClose(): void
}) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [keyName, setKeyName] = useState<string>()
  const cur = p.current && p.wallets.some((w) => w.id === p.current!.wallet) ? p.current : undefined
  const k = useKeyPicker(p.wallets, p.onKeys, [], () => setError(''), cur?.key, cur && { wallet: cur.wallet, ...(p.popup?.(cur.wallet) && { keys: [{ address: cur.key }] }) })
  const label = p.wallets.find((w) => w.id === k.wallet)?.label ?? k.wallet ?? ''
  const gov = (keyName ?? label).trim()
  const keys = k.fields.held?.keys
  const newKey = () => {
    const id = k.wallet!
    setBusy(true); setError('')
    p.onNewKey!(id).then((a) => { k.fields.onWallet(id); k.fields.onPick(a) }, (e) => { if (!cancelled(e)) setError(e instanceof Error ? e.message : String(e)) })
      .finally(() => setBusy(false))
  }
  const submit = () => {
    const bad = checkChainName(p.chains, name)
    if (bad) return setError(bad)
    setBusy(true)
    p.onCreate!(name.trim(), desc.trim(), govChoice(k.wallet!, k.raw, gov))
      .catch((e) => { if (!cancelled(e)) setError(e instanceof Error ? e.message : String(e)); setBusy(false) })
  }
  return (
    <Modal title="New chain" intro="It starts local, in this browser. You can deploy it later." error={error}
      confirmLabel="Create chain" canConfirm={!!p.onCreate && !busy && k.wallet !== undefined && k.raw !== '' && gov !== ''} onConfirm={submit} onClose={p.onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <label style={S.label}>Name
          <input type="text" autoFocus value={name} onChange={(e) => { setName(e.target.value); setError('') }} placeholder="e.g. Household ledger" style={S.input} />
        </label>
        <label style={S.label}>Description (optional)
          <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} style={S.input} />
        </label>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <legend style={{ ...S.label, padding: 0, marginBottom: 6 }}>Governed by</legend>
          <label style={S.label}>Wallet
            <select value={k.wallet} onChange={(e) => { k.fields.onWallet(e.target.value); setKeyName(undefined) }} disabled={busy} style={S.input}>
              {p.wallets.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
          </label>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {keys?.length ? <label style={S.label}>Key
            <select value={k.fields.picked} onChange={(e) => k.fields.onPick(e.target.value)} disabled={busy} style={{ ...S.input, fontFamily: FONT.mono, fontSize: 13 }}>
              {keys.map((x) => <option key={x.address} value={x.address}>{x.label ? `${x.label} · ${short(x.address)}` : x.address}</option>)}
            </select>
          </label> : <span style={{ fontSize: 13 }}>{k.fields.held?.error ?? (keys ? `${label} has no keys yet — create one there.` : 'Reading the wallet’s keys…')}</span>}
          </div>
          {p.onNewKey && k.wallet && p.generators?.includes(k.wallet) && (p.protection
            ? <div style={{ flex: 'none' }}><GenerateButton label="New key" value={p.protection.value} onChange={p.protection.onChange} busy={busy} onGenerate={newKey} /></div>
            : <button type="button" disabled={busy} onClick={newKey} className="hov" style={{ ...S.secondary(!busy), flex: 'none' }}>＋ New key</button>)}
          </div>
          <label style={S.label}>Name for this key
            <input type="text" value={keyName ?? label} onChange={(e) => setKeyName(e.target.value)} disabled={busy} style={S.input} />
          </label>
        </fieldset>
      </div>
    </Modal>
  )
}
