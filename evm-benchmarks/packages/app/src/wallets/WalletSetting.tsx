// Wallet: This browser ▾ / Wallet at a URL… / Copy and paste. A URL is used once Use takes it.
import { useState } from 'react'
import { S } from '../theme'
import { walletUrl, type WalletChoice } from './wallets'

const control = { ...S.input, minHeight: 36, fontSize: 13 }

export function WalletSetting(p: { choice: WalletChoice; onChange(c: WalletChoice): void }) {
  const current = p.choice.kind === 'window' ? p.choice.url : ''
  const [picking, setPicking] = useState(false) // Wallet at a URL… chosen, no URL taken yet
  const [url, setUrl] = useState(current)
  const kind = picking ? 'window' : p.choice.kind
  const taken = walletUrl(url)
  const canUse = !!taken && taken !== current
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <label style={{ ...S.label, flexDirection: 'row', alignItems: 'center', gap: 8 }}>Wallet:
        <select value={kind} style={control} onChange={(e) => {
          const k = e.target.value as WalletChoice['kind']
          setPicking(k === 'window')
          if (k !== 'window') p.onChange({ kind: k })
        }}>
          <option value="browser">This browser</option>
          <option value="window">Wallet at a URL…</option>
          <option value="manual">Copy and paste</option>
        </select>
      </label>
      {kind === 'window' && <form onSubmit={(e) => { e.preventDefault(); if (canUse) { setPicking(false); p.onChange({ kind: 'window', url: taken }) } }} style={{ display: 'flex', gap: 8 }}>
        <input type="url" aria-label="Wallet URL" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:5181" spellCheck={false} style={control} />
        <button type="submit" disabled={!canUse} className="hov" style={{ ...S.secondary(canUse), minHeight: 36, padding: '0 12px', fontSize: 13 }}>Use</button>
      </form>}
    </div>
  )
}
