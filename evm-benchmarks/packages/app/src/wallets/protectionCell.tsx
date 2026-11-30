import { mechanismOfLabel } from '../keys/protection'
import { ProtectionIcon } from '../keys/ProtectionIcon'
import { C } from '../theme'
import type { KeyRow } from './view'

/** The wallet's label for a key (This browser: its protection), with its icon; empty when the wallet gives none. */
export const protectionCell = (r: KeyRow) => r.label ? <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 13, color: C.muted }}>
  {mechanismOfLabel(r.label) && <ProtectionIcon m={mechanismOfLabel(r.label)!} size={14} />}{r.label}</span> : null
