// Sign in: choose a key, like picking an account. The keys known on this device, the last used first and preselected.
import { Modal } from '../shell/Modal'
import { C, FONT, S, short } from '../theme'
import type { KeyPick, PickerKey } from './current'
import { mechanismOfLabel } from './protection'
import { ProtectionIcon } from './ProtectionIcon'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const isLast = (k: KeyPick, last?: KeyPick) => !!last && k.wallet === last.wallet && same(k.key, last.key)

/** `keys` with the last-used one first (the rest in their order). */
export const chooserRows = (keys: PickerKey[], last?: KeyPick): PickerKey[] => {
  const i = keys.findIndex((k) => isLast(k, last))
  return i < 0 ? keys : [keys[i]!, ...keys.slice(0, i), ...keys.slice(i + 1)]
}

/**
 * The `Choose a key` modal: `rows` (chooserRows), `selected` the selected key (a key, not a row, so it holds while the list
 * changes; none or gone: the first row, the last used), each with its wallet's name and,
 * for This browser's, its protection (`protections`, by lowercase address). Sign in: `onChoose` that key (its own unlock runs
 * then, if it needs one). No keys: a link to Wallets.
 */
export function KeyChooser(p: {
  rows: PickerKey[]; selected?: KeyPick; protections?: Record<string, string>
  onSelect(k: KeyPick): void; onChoose(k: KeyPick): void; onClose(): void; onWallets(): void
}) {
  const sel = Math.max(0, p.rows.findIndex((r) => isLast(r, p.selected)))
  const k = p.rows[sel]
  return (
    <Modal title="Choose a key" intro="Sign in with one of the keys on this device." confirmLabel="Sign in" canConfirm={!!k}
      onConfirm={() => { if (k) p.onChoose({ wallet: k.wallet, key: k.key }) }} onClose={p.onClose}>
      {p.rows.length === 0
        ? <p style={{ margin: 0, fontSize: 14 }}>No keys on this device yet. <a href="?s=wallets" onClick={(e) => { e.preventDefault(); p.onWallets() }}>Open Wallets</a></p>
        : <div role="radiogroup" aria-label="Keys" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {p.rows.map((r, i) => {
            const prot = p.protections?.[r.key.toLowerCase()], m = mechanismOfLabel(prot)
            return (
              <label key={`${r.wallet}|${r.key}`} className="hov" style={{ ...S.menuItem, display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                <input type="radio" name="key" checked={i === sel} onChange={() => p.onSelect({ wallet: r.wallet, key: r.key })} />
                <span title={r.key} style={{ fontFamily: FONT.mono, fontSize: 13 }}>{short(r.key)}</span>
                <span style={{ fontSize: 13, color: C.muted }}>{r.label}</span>
                {prot && <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 13, color: C.muted }}>{m && <ProtectionIcon m={m} size={14} />}{prot}</span>}
              </label>
            )
          })}
        </div>}
    </Modal>
  )
}
