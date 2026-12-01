// How This browser protects a key: the Generate menu and Import radio's choices, and each mechanism's label in the key list.
import type { Mechanism } from '@evmb/keys'

export const PROTECTIONS: { id: Mechanism; label: string }[] = [
  { id: 'passkey-prf', label: 'Passkey' }, { id: 'passphrase', label: 'Passphrase' }, { id: 'none', label: 'No protection' },
]
const LABELS: Record<Mechanism, string> = { 'passkey-prf': 'Passkey', passphrase: 'Passphrase', none: 'No protection' }
export const protectionLabel = (m?: Mechanism): string | undefined => (m ? LABELS[m] : undefined)

const KEY = 'protect-with'
/** The remembered choice (Passphrase when none, invalid, or localStorage is unavailable). */
export function loadProtection(): Mechanism {
  try { const v = localStorage.getItem(KEY); return PROTECTIONS.some((p) => p.id === v) ? (v as Mechanism) : 'passphrase' } catch { return 'passphrase' }
}
export function saveProtection(m: Mechanism): void {
  try { localStorage.setItem(KEY, m) } catch { /* private mode: not remembered */ }
}
/** The mechanism a key-list label names (the inverse of `protectionLabel`). */
export const mechanismOfLabel = (l?: string): Mechanism | undefined => (Object.keys(LABELS) as Mechanism[]).find((m) => LABELS[m] === l)
