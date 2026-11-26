import type { ContractView } from '@evmb/workspace'
import { C, FONT } from '../theme'
import { TYPES, contractCard, permBadge, tile } from './view'

/** A contract other than Onboarding: its name, address, recipe and params, read-only. */
export function ContractDetail(p: { contract: ContractView; chainName: string }) {
  const k = p.contract
  const c = contractCard(k, p.chainName)
  const field = (label: string, value: string, mono = false) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <dt style={{ fontSize: 13, fontWeight: 500, color: C.muted }}>{label}</dt>
      <dd style={{ margin: 0, fontSize: 14, color: C.ink, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', ...(mono && { fontFamily: FONT.mono }) }}>{value}</dd>
    </div>
  )
  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '28px 24px 64px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={tile(c.type, 56, 14)}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={TYPES[c.type].icon} /></svg>
        </span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 260px' }}>
          <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.02em' }}>{c.name}</h2>
          <span style={{ fontSize: 14, color: C.muted }}>{c.sub}</span>
        </div>
        <span style={permBadge(c.perm)}>{c.perm}</span>
      </div>
      <dl style={{ margin: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 14 }}>
        {field('Name', k.name)}
        {field('Address', k.address, true)}
        {field('Recipe', k.recipe)}
        {field('Params', k.params, true)}
      </dl>
    </div>
  )
}
