import type { Address } from 'viem'
import { resolve, type AccessView, type Contact, type GrantResult, type Group, type Ref, type Workspace } from '@evmb/workspace'

const ROLES = ['', 'Read', 'Write', 'Owner'] as const

/** The chains, among the access views already read, where `ref` has any address: best role of its addresses, ` (some keys)` when not all are covered. */
export function accessOf(ref: Ref, views: Map<string, { name: string; view: AccessView }>, contacts: Contact[], groups: Group[], held: Address[]): { chainId: string; name: string; role: string }[] {
  const addresses = resolve(ref, contacts, groups, held).addresses.map((a) => a.toLowerCase())
  return [...views].flatMap(([chainId, { name, view }]) => {
    const rank = (a: string) => {
      const m = view.members.find((x) => x.address.toLowerCase() === a)
      return a === view.admin.toLowerCase() ? 3 : m?.role === 'writer' ? 2 : m ? 1 : 0
    }
    const ranks = addresses.map(rank)
    const best = Math.max(0, ...ranks)
    return best ? [{ chainId, name, role: ROLES[best] + (ranks.includes(0) ? ' (some keys)' : '') }] : []
  })
}

/** The Grant notice after a grant to several keys. */
export const grantNotice = (r: GrantResult, role: 'read' | 'write') =>
  `Gave ${r.granted.length} keys ${role === 'read' ? 'Read' : 'Write'} access.` +
  (r.skipped.length ? ` ${r.skipped.length} already had it.` : '') +
  (r.failed.length ? ` ${r.failed.length} failed: ${r.failed[0]!.reason}` : '')

/**
 * Grant `role` on chain `id` to every address `ref` resolves to, then its fresh access and the notice to show.
 * Nothing resolved: rejects with the first problem, sending nothing.
 */
export async function grantRef(ws: Pick<Workspace, 'grantMany' | 'access'>, id: string, ref: Ref, role: 'read' | 'write', contacts: Contact[], groups: Group[], held: Address[]) {
  const { addresses, problems } = resolve(ref, contacts, groups, held)
  if (addresses.length === 0) throw new Error(problems[0])
  const r = await ws.grantMany(id, addresses, role)
  return { view: await ws.access(id), notice: grantNotice(r, role), failed: r.failed.length > 0 }
}
