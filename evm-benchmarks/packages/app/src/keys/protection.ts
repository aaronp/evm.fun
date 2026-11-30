// How This browser protects a key: the New key and Import radio's choices, and each mechanism's label in the key list.
import type { Mechanism } from '@evmb/keys'

export const PROTECTIONS: { id: Mechanism; label: string }[] = [
  { id: 'passkey-prf', label: 'Passkey' }, { id: 'passphrase', label: 'Passphrase' }, { id: 'none', label: 'Nothing' },
]
const LABELS: Record<Mechanism, string> = { 'passkey-prf': 'Passkey', passphrase: 'Passphrase', none: 'No protection' }
export const protectionLabel = (m?: Mechanism): string | undefined => (m ? LABELS[m] : undefined)
