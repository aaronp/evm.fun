// Permissions: who can change an app.
import { zeroAddress, type Address } from 'viem'
import type { ContractView } from '@evmb/workspace'
import { card } from '../contracts/view'
import { Stopped } from '../identity/IdentityCard'
import { C, FONT, short } from '../theme'
import { labelOf } from './group'
import { kindOf } from './kinds'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** `a` by its installed label, else short */
const named = (a: Address, installed: ContractView[]) => {
  const c = installed.find((x) => same(x.address, a))
  return c ? <b>{labelOf(installed, c.name)}</b> : <span title={a} style={{ fontFamily: FONT.mono }}>{short(a)}</span>
}

/**
 * `c`'s Aliases entry `access` (zero, or the chain's ChainAccess, the `aliases` self-entry's access: the chain's access list), and `rule`: for a contract guarded by the chain's policy, the
 * key group its WRITE rule resolves to (zero: no rule yet; null: not guarded; undefined: not read yet); named from `installed`.
 */
export function PermissionsPanel(p: { c: ContractView; installed: ContractView[]; rule?: Address | null; error?: string }) {
  const row = { margin: 0, fontSize: 14, color: C.text } as const
  const chainAccess = p.installed.find((x) => kindOf(x)?.id === 'aliases')?.access
  const list = same(p.c.access, zeroAddress) || (!!chainAccess && same(p.c.access, chainAccess))
  return (
    <section aria-label="Permissions" style={card}>
      <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Permissions</h3>
      <p style={row}>Its entry is managed by {list ? 'the chain’s access list' : named(p.c.access, p.installed)}.</p>
      {p.error ? <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}><Stopped t={p.error} /></p>
        : p.rule === null ? <p style={row}>Not guarded by the chain’s policy.</p>
        : p.rule && same(p.rule, zeroAddress) ? <p style={row}>The chain’s policy has no rule for it yet.</p>
        : p.rule && <p style={row}>Changes need {named(p.rule, p.installed)}, by the chain’s policy.</p>}
    </section>
  )
}
