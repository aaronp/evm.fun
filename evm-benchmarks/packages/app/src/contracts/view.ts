import { parseRecipe, type ContractView } from '@evmb/workspace'
import { ONBOARDING_DESC, builtins } from '../studio/catalogue'
import type { MarketEntry } from '../studio/market'
import { C, ICONS, short } from '../theme'

/** The prototype's TYPES, in its order (the second tier groups by it). */
export const TYPES = {
  Escrow: { tint: '#FEF6EE', ink: '#B93815', icon: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v2' },
  Identity: { tint: '#F4F3FF', ink: '#5925DC', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1' },
  Token: { tint: '#EEF4FF', ink: '#3538CD', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v10M9 10h6M9 14h6' },
  Registry: { tint: '#F0F9FF', ink: '#026AA2', icon: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01' },
  Governance: { tint: '#ECFDF3', ink: '#067647', icon: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9' },
  Storage: { tint: '#F0F9FF', ink: '#026AA2', icon: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3' },
  Access: { tint: '#FDF2FA', ink: '#C11574', icon: ICONS.access },
  // not in the prototype: the built-in HTTP API
  API: { tint: '#F0FDF9', ink: '#107569', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18' },
  Custom: { tint: '#F2F4F7', ink: '#344054', icon: 'M16 18l6-6-6-6M8 6l-6 6 6 6' },
} as const
export type ContractType = keyof typeof TYPES

// defined beside the built-ins: catalogue.ts needs it as it loads, and this module reads catalogue.ts only when called
export { ONBOARDING_DESC }

export const typeOf = (t: string | undefined): ContractType => (t !== undefined && Object.hasOwn(TYPES, t) ? (t as ContractType) : 'Custom')

/**
 * An alias as the prototype's card: `onboarding` is the Onboarding template. Its type from its recipe: a built-in's,
 * or the marketplace entry's when `market` (the current index) has it; otherwise `onboarding` is Access, the rest Custom.
 */
export function contractCard(c: ContractView, chainName: string, market?: { url: string; entries: MarketEntry[] }) {
  const onboarding = c.name === 'onboarding'
  const r = parseRecipe(c.recipe)
  const type: ContractType = r?.kind === 'builtin' ? typeOf(builtins.find((b) => b.id === r.id)?.type)
    : r?.kind === 'market' && r.index === market?.url ? typeOf(market.entries.find((e) => e.id === r.id)?.type)
    : onboarding ? 'Access' : 'Custom'
  return {
    name: onboarding ? 'Onboarding' : c.name, type, sub: `${type} · ${chainName}`,
    desc: onboarding ? ONBOARDING_DESC : '', perm: onboarding ? 'Own rules · 1 role' : 'Chain access',
    short: short(c.address), opensOnboarding: onboarding,
  }
}
export type ContractCardView = ReturnType<typeof contractCard>

/** A contract page's card (Read, Write, Events, APIs …). */
export const card = { margin: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 } as const

/** The prototype's S.tile for a type. */
export const tile = (type: ContractType, size: number, r: number) => ({
  flex: 'none', display: 'grid', placeItems: 'center', width: size, height: size, borderRadius: r, background: TYPES[type].tint, color: TYPES[type].ink,
}) as const

/** The prototype's S.badge for a card's permission. */
export const permBadge = (perm: string) => ({
  display: 'inline-flex', alignItems: 'center', padding: '3px 8px', borderRadius: 999, fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap',
  ...(perm === 'Chain access' ? { background: '#F2F4F7', color: '#344054' } : { background: '#FFFAEB', color: '#B54708' }),
}) as const
