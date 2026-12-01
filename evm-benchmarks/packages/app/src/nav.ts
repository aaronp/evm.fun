// Navigation in the URL query: s (section), on (chain id), app, item, panel, sel (the selected row's address, lowercase; in Aliases, its alias). Other params (chain, code, approve, auto) are kept as they are.
import type { Ref } from '@evmb/workspace'
import type { Panel } from './apps/GearMenu'
import type { Section } from './shell/Nav'

export type Nav = { s?: Section; on?: string; app?: string; item?: string; panel?: Panel; sel?: string }

const SECTIONS: readonly string[] = ['contracts', 'chains', 'wallets', 'contacts'] satisfies Section[]
/** a panel's URL value */
const PANEL: Record<Panel, string> = { Permissions: 'permissions', 'Read & write': 'read', Events: 'events', ABI: 'abi', 'Block explorer': 'explorer', APIs: 'apis' }
const KEYS = ['s', 'on', 'app', 'item', 'panel', 'sel'] as const

/** The navigation in `search`; unknown sections and panels, and empty values, are left out. */
export function parseNav(search: string): Nav {
  const q = new URLSearchParams(search)
  const n: Nav = {}
  const s = q.get('s')
  if (s && SECTIONS.includes(s)) n.s = s as Section
  for (const k of ['on', 'app', 'item'] as const) { const v = q.get(k); if (v) n[k] = v }
  const panel = (Object.keys(PANEL) as Panel[]).find((p) => PANEL[p] === q.get('panel'))
  if (panel) n.panel = panel
  const sel = q.get('sel')
  if (sel) n.sel = sel.toLowerCase()
  return n
}

/** `search` with `n` as its navigation (in the order s, on, app, item, panel, sel, first; empty fields left out), other params kept. */
export function formatNav(n: Nav, search: string): string {
  const q = new URLSearchParams()
  for (const k of KEYS) { const v = k === 'panel' ? n.panel && PANEL[n.panel] : n[k]; if (v) q.set(k, v) }
  for (const [k, v] of new URLSearchParams(search)) if (!(KEYS as readonly string[]).includes(k)) q.append(k, v)
  const out = q.toString()
  return out && `?${out}`
}

/** Contacts' `app`: `contact:<id>` or `group:<id>`. */
export const refApp = (r: Ref) => `${r.kind}:${r.id}`
export function refOf(app?: string): Ref | undefined {
  const m = app?.match(/^(contact|group):(.+)$/)
  return m ? { kind: m[1] as Ref['kind'], id: m[2] } : undefined
}
