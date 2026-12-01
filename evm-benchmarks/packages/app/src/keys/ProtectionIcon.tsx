import type { Mechanism } from '@evmb/keys'

const PATHS: Record<Mechanism, JSX.Element> = {
  // fingerprint
  'passkey-prf': <><path d="M12 11v3a6 6 0 0 1-1 3.3" /><path d="M8 11a4 4 0 0 1 8 0v2.5a9 9 0 0 1-1.5 5" /><path d="M5 11a7 7 0 0 1 14 0v1" /><path d="M5 15v-1.5" /><path d="M8.5 16.5a13 13 0 0 1-.5 3" /></>,
  // closed lock
  passphrase: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  // open lock
  none: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 7.5-2" /></>,
}

/** A mechanism's icon: Passkey a fingerprint, Passphrase a closed lock, No protection an open lock. */
export function ProtectionIcon({ m, size = 16 }: { m: Mechanism; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}>{PATHS[m]}</svg>
}
