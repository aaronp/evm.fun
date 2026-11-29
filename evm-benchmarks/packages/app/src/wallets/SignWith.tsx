// Sign with: which of the wallets holding one of the action's keys signs it. Hidden with fewer than two to choose from.
import { S } from '../theme'

export type WalletOption = { id: string; label: string }

/** `value` undefined: the first option (the workspace lists its default wallet first). */
export function SignWith(p: { options: WalletOption[]; value?: string; onChange(id: string): void }) {
  if (p.options.length < 2) return null
  return (
    <label style={{ ...S.label, flexDirection: 'row', alignItems: 'center', gap: 8 }}>Sign with
      <select value={p.value ?? p.options[0]!.id} onChange={(e) => p.onChange(e.target.value)} style={{ ...S.input, minHeight: 36, fontSize: 13 }}>
        {p.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  )
}

/** The wallet that signs: the one chosen while still offered, else the first offered (none: undefined, the workspace's default). */
export const chosen = (options: WalletOption[], value?: string) => (options.some((o) => o.id === value) ? value : options[0]?.id)
