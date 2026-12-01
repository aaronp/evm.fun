// Every contract icon (grid card, app title, Aliases table and drawer, nav pins): a type icon or any Lucide icon, in a colour and fill (plan 52).
import { createElement, useEffect, useState, type CSSProperties } from 'react'
import type { Meta } from '@evmb/workspace'
import { C } from '../theme'
import { TYPES, type ContractType } from './view'

/** The colour choices, from the app's type tints and inks (red: its error colours). */
export const COLOURS = {
  indigo: TYPES.Token, blue: TYPES.Registry, green: TYPES.Governance, amber: TYPES.Escrow,
  red: { tint: C.errorBg, ink: C.error }, pink: TYPES.Access, teal: TYPES.API, grey: TYPES.Custom,
} as const satisfies Record<string, { tint: string; ink: string }>
export type Colour = keyof typeof COLOURS
export const STYLES = ['tinted', 'solid', 'outline'] as const

type IconNode = [tag: string, attrs: Record<string, string | number | undefined>][]
/** `ArrowDownAZ` → `arrow-down-az`, `ALargeSmall` → `a-large-small`: what `lucide:<name>` stores. */
const kebab = (n: string) => n.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').replace(/([a-zA-Z])(\d)/g, '$1-$2').toLowerCase()

/** Lucide's set by kebab name (aliases too), once loaded; `ICONS` each glyph once, under its last name; `failed`: the last load failed. */
let LIB: Map<string, IconNode> | undefined
let ICONS: string[] = []
let loading: Promise<Map<string, IconNode>> | undefined
let failed = false
/** Loads Lucide (its own chunk) once; a failed load rejects and is forgotten, so the next call retries (`load`: the import, for tests). */
export function loadLucide(load: () => Promise<{ icons: unknown }> = () => import('lucide')): Promise<Map<string, IconNode>> {
  return loading ??= load().then((m) => {
    LIB = new Map(Object.entries(m.icons as Record<string, IconNode>).map(([k, v]) => [kebab(k), v]))
    const last = new Map<IconNode, string>()
    for (const [name, node] of LIB) last.set(node, name)
    ICONS = [...last.values()].sort()
    failed = false
    return LIB
  }, (e) => { loading = undefined; failed = true; throw e })
}

/** The set once loaded (undefined meanwhile) and whether the last load failed; `need` starts the load, a new `retry` tries again. */
export function useLucide(need: boolean, retry = 0) {
  const [s, set] = useState({ lib: LIB, failed })
  useEffect(() => {
    if (need && !s.lib) loadLucide().then((lib) => set({ lib, failed: false }), () => set({ lib: undefined, failed: true }))
  }, [need, s.lib, retry])
  return s
}

/** Lucide names containing `q` (any case), at most `max`; [] for a blank query or before load. */
export function searchIcons(q: string, max = 48): string[] {
  const s = q.trim().toLowerCase()
  return s ? ICONS.filter((n) => n.includes(s)).slice(0, max) : []
}

/** The glyph: a TYPES path, or a Lucide node as elements. */
export function Glyph(p: { d: string | IconNode; size: number }) {
  return (
    <svg aria-hidden="true" width={p.size} height={p.size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {typeof p.d === 'string' ? <path d={p.d} /> : p.d.map(([tag, a], i) => createElement(tag, { key: i, ...a }))}
    </svg>
  )
}

/** Lucide's `name` (else `fallback`) once the set loads, `fallback` if it failed; nothing meanwhile. */
function LucideGlyph(p: { name: string; fallback: string; size: number }) {
  const { lib, failed } = useLucide(true)
  return lib || failed ? <Glyph d={lib?.get(p.name) ?? p.fallback} size={p.size} /> : null
}

/**
 * `meta`'s icon in a `size` tile: `icon` a TYPES id or `lucide:<name>` (unknown, or a name Lucide lacks: the kind's type, Custom
 * without one); `color` one of COLOURS (else the kind's type colours); `style` solid, outline, else tinted. A Lucide icon loads
 * the set on first show, the empty tile meanwhile (the kind's icon if it fails).
 */
export function ContractIcon({ meta, kind, size }: { meta?: Pick<Meta, 'icon' | 'color' | 'style'>; kind?: { type: ContractType }; size: number }) {
  const icon = meta?.icon
  const type: ContractType = icon && Object.hasOwn(TYPES, icon) ? (icon as ContractType) : kind?.type ?? 'Custom'
  const { tint, ink } = meta?.color && Object.hasOwn(COLOURS, meta.color) ? COLOURS[meta.color as Colour] : TYPES[type]
  const look: CSSProperties = meta?.style === 'solid' ? { background: ink, color: '#FFFFFF' }
    : meta?.style === 'outline' ? { background: 'transparent', color: ink, border: `1.5px solid ${ink}` } : { background: tint, color: ink }
  const g = Math.round(size / 2)
  return (
    <span aria-hidden="true" style={{ flex: 'none', boxSizing: 'border-box', display: 'grid', placeItems: 'center', width: size, height: size, borderRadius: size >= 36 ? 10 : 8, ...look }}>
      {icon?.startsWith('lucide:') ? <LucideGlyph name={icon.slice(7)} fallback={TYPES[type].icon} size={g} /> : <Glyph d={TYPES[type].icon} size={g} />}
    </span>
  )
}
