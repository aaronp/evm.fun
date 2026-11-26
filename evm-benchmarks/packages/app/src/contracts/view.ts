import type { ContractView } from '@evmb/workspace'
import { ICONS, short } from '../theme'

/** The prototype's TYPES (the ones built-ins and marketplace entries use, plus Custom for the rest). */
export const TYPES = {
  Access: { tint: '#FDF2FA', ink: '#C11574', icon: ICONS.access },
  Token: { tint: '#EEF4FF', ink: '#3538CD', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v10M9 10h6M9 14h6' },
  Storage: { tint: '#F0F9FF', ink: '#026AA2', icon: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3' },
  Custom: { tint: '#F2F4F7', ink: '#344054', icon: 'M16 18l6-6-6-6M8 6l-6 6 6 6' },
} as const
export type ContractType = keyof typeof TYPES

/** The prototype's Onboarding template description. */
export const ONBOARDING_DESC = 'Issues access codes that let someone deploy a chain of their own. Set how long each code lasts and how many deployments it allows.'

/** An alias as the prototype's card: `onboarding` is the Onboarding template; any other alias is Custom. */
export function contractCard(c: ContractView, chainName: string) {
  const onboarding = c.name === 'onboarding'
  const type: ContractType = onboarding ? 'Access' : 'Custom'
  return {
    name: onboarding ? 'Onboarding' : c.name, type, sub: `${type} · ${chainName}`,
    desc: onboarding ? ONBOARDING_DESC : '', perm: onboarding ? 'Own rules · 1 role' : 'Chain access',
    short: short(c.address), opensOnboarding: onboarding,
  }
}
export type ContractCardView = ReturnType<typeof contractCard>

/** The prototype's S.tile for a type. */
export const tile = (type: ContractType, size: number, r: number) => ({
  flex: 'none', display: 'grid', placeItems: 'center', width: size, height: size, borderRadius: r, background: TYPES[type].tint, color: TYPES[type].ink,
}) as const

/** The prototype's S.badge for a card's permission. */
export const permBadge = (perm: string) => ({
  display: 'inline-flex', alignItems: 'center', padding: '3px 8px', borderRadius: 999, fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap',
  ...(perm === 'Chain access' ? { background: '#F2F4F7', color: '#344054' } : { background: '#FFFAEB', color: '#B54708' }),
}) as const
