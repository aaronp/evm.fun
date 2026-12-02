import type { Address } from 'viem'
import type { KeyPick, PickerKey } from '../keys/current'
import { C, FONT, S, short } from '../theme'

export type { PickerKey }

export type ProfileProps = {
  open: boolean; me?: Address
  /** the current key's wallet id, and its name */
  meWallet?: string; meLabel?: string
  /** false: the current key has no session (its popup closed, Lock): it is listed to choose again */
  signedIn?: boolean
  /** every key known in every wallet (This browser's; a popup wallet's once read) */
  keys: PickerKey[]
  /** popup wallets whose keys aren't read yet: `Keys in <label>…` reads them (primed in the click) */
  unread?: { id: string; label: string }[]
  onToggle(): void; onChoose(p: KeyPick): void; onRead?(wallet: string): void; onLock(): void
  /** opens the walkthroughs above the page */
  onWalkthroughs?(): void
}

const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase()

/** The profile menu: the Current key (its address and wallet), the other keys in every wallet to switch to, Walkthroughs, Lock. */
export function ProfileMenu(p: ProfileProps) {
  const item = (label: string, run: () => void, mono = false, key = label) => (
    <button key={key} type="button" role="menuitem" className="hov" onClick={() => { p.onToggle(); run() }}
      style={mono ? { ...S.menuItem, fontFamily: FONT.mono, fontSize: 13 } : S.menuItem}>{label}</button>
  )
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" onClick={p.onToggle} aria-haspopup="menu" aria-expanded={p.open} aria-label="Profile menu" style={{ ...S.avatar, cursor: 'pointer' }}>Key</button>
      {p.open && (
        <div role="menu" aria-label="Profile" style={S.menu}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 10 }}>
            <span aria-hidden="true" style={S.avatar}>Key</span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>Current key</span>
              <span title={p.me} style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.me ? `${short(p.me)}${p.meLabel ? ` · ${p.meLabel}` : ''}` : 'No keys yet'}</span>
            </span>
          </div>
          <div style={{ height: 1, background: C.divider, margin: '2px 0' }} />
          {p.keys.filter((k) => p.signedIn === false || !(k.wallet === p.meWallet && same(k.key, p.me))).map((k) => item(`Use ${short(k.key)} · ${k.label}`, () => p.onChoose({ wallet: k.wallet, key: k.key }), true, `${k.wallet}|${k.key}`))}
          {p.onRead && (p.unread ?? []).map((w) => item(`Keys in ${w.label}…`, () => p.onRead!(w.id), false, `read|${w.id}`))}
          {p.onWalkthroughs && item('Walkthroughs', p.onWalkthroughs)}
          {item('Lock', p.onLock)}
        </div>
      )}
    </div>
  )
}
