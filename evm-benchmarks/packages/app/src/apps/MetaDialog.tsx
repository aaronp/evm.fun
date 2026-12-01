// The gear's Rename, icon & position: an installed contract's label, icon, colour and fill (moving is the arrows beside its title).
import { useState, type ReactNode } from 'react'
import type { ContractView, Meta } from '@evmb/workspace'
import { COLOURS, ContractIcon, STYLES, searchIcons, useLucide } from '../contracts/ContractIcon'
import { TYPES, type ContractType } from '../contracts/view'
import { useRun } from '../identity/IdentityCard'
import { Modal } from '../shell/Modal'
import { C, S } from '../theme'
import type { Kind } from './kinds'

/** What MetaFields edits: `icon` a TYPES id or `lucide:<name>` (undefined: the kind's); `color`, `style` undefined: the kind's colours, tinted; `nav`: Show in nav bar. */
export type Look = { label: string; icon?: string; color?: string; style?: Meta['style']; nav?: boolean }

/** `c`'s meta as Look, as stored: an icon, colour or style this app doesn't know is kept (ContractIcon falls back when showing it), so a Save leaves it. */
export const lookOf = (c: ContractView): Look => ({ label: c.meta.label ?? '', icon: c.meta.icon, color: c.meta.color, style: c.meta.style, nav: c.meta.nav })

/** Save: a blank label clears it; the kind's own icon (its type, Custom without a kind), tinted (the default) and not in the nav store none. */
export const saveMeta = (l: Look, kind?: Kind): Pick<Meta, 'label' | 'icon' | 'color' | 'style' | 'nav'> => ({
  label: l.label.trim() || undefined, icon: l.icon === (kind?.type ?? 'Custom') ? undefined : l.icon,
  color: l.color, style: l.style === 'tinted' ? undefined : l.style, nav: l.nav || undefined,
})

/** `c`'s Label, Icon, Colour and Fill. `onSave` gets the new meta (undefined clears); it rejects with the error to show. */
export function MetaDialog(p: { c: ContractView; kind?: Kind; onSave(m: Pick<Meta, 'label' | 'icon' | 'color' | 'style' | 'nav'>): Promise<void>; onClose(): void }) {
  const type = p.kind?.type ?? 'Custom'
  const [look, setLook] = useState<Look>(() => { const l = lookOf(p.c); return { ...l, icon: l.icon ?? type } })
  const { busy, error, run } = useRun()
  const save = () => run(() => p.onSave(saveMeta(look, p.kind)), p.onClose)
  return (
    <Modal title="Rename, icon & position" intro={`How ${p.c.name} shows on this chain. To move it, use the arrows beside its name.`} error={error}
      confirmLabel="Save" canConfirm={!busy} canClose={!busy} onConfirm={save} onClose={p.onClose}>
      <MetaFields alias={p.c.name} look={look} onLook={setLook} kind={type} />
    </Modal>
  )
}

const radio = (key: string, label: string, on: boolean, pick: () => void, body: ReactNode, text = false) => (
  <button key={key} type="button" role="radio" aria-checked={on} aria-label={text ? undefined : label} title={label} onClick={pick}
    style={{ padding: text ? '6px 12px' : 0, border: `2px solid ${on ? C.accent : text ? C.field : 'transparent'}`, borderRadius: 12, background: '#FFFFFF', font: 'inherit', fontSize: 13, cursor: 'pointer', display: 'grid', placeItems: 'center' }}>{body}</button>
)
const row = { display: 'flex', flexWrap: 'wrap', gap: 8 } as const
const swatch = (ink: string) => <span style={{ display: 'block', width: 28, height: 28, borderRadius: 999, background: ink }} />
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)

/**
 * The Label (max 40; `alias` its placeholder), Icon (one radio per TYPES id, then Search icons over Lucide: its results, else the
 * current Lucide icon), Colour (Kind’s colour, then COLOURS) and Fill (Tinted, Solid, Outline) fields; previews in the chosen
 * colour and fill. `kind`: the kind's type; with `kindChoice`, first a "Kind’s icon" radio, checked when `look.icon` is undefined.
 * Lucide loads when the search is focused or the icon is one; a failed load says so and retries on the next focus.
 */
export function MetaFields(p: { alias: string; look: Look; onLook(l: Look): void; kind: ContractType; kindChoice?: boolean }) {
  const { look, onLook } = p
  const set = (o: Partial<Look>) => onLook({ ...look, ...o })
  const [q, setQ] = useState('')
  // focuses of Search icons: the first loads Lucide, each later one retries a failed load
  const [want, setWant] = useState(0)
  const current = look.icon?.startsWith('lucide:') ? look.icon.slice(7) : undefined
  const { lib, failed } = useLucide(want > 0 || current !== undefined, want)
  const found = lib ? (q.trim() ? searchIcons(q) : current !== undefined ? [current] : []) : []
  const preview = (icon?: string) => <ContractIcon meta={{ icon, color: look.color, style: look.style }} kind={{ type: p.kind }} size={40} />
  const icon = (value: string | undefined, label: string) => radio(label, label, look.icon === value, () => set({ icon: value }), preview(value))
  return <>
    <label style={S.label}>Label<input type="text" value={look.label} maxLength={40} placeholder={p.alias} onChange={(e) => set({ label: e.target.value })} style={S.input} /></label>
    <div style={S.label}>Icon
      <div role="radiogroup" aria-label="Icon" style={row}>
        {p.kindChoice && icon(undefined, 'Kind’s icon')}
        {(Object.keys(TYPES) as ContractType[]).map((t) => icon(t, t))}
      </div>
      <input type="search" aria-label="Search icons" placeholder="Search icons" value={q} onFocus={() => setWant((n) => n + 1)} onChange={(e) => setQ(e.target.value)} style={S.input} />
      {failed && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.error }}>Couldn't load icons.</p>}
      {found.length > 0 && <div role="radiogroup" aria-label="Icon results" style={row}>{found.map((n) => icon(`lucide:${n}`, n))}</div>}
    </div>
    <div style={S.label}>Colour
      <div role="radiogroup" aria-label="Colour" style={row}>
        {radio('kind', 'Kind’s colour', look.color === undefined, () => set({ color: undefined }), swatch(TYPES[p.kind].ink))}
        {Object.entries(COLOURS).map(([c, { ink }]) => radio(c, cap(c), look.color === c, () => set({ color: c }), swatch(ink)))}
      </div>
    </div>
    <div style={S.label}>Fill
      <div role="radiogroup" aria-label="Fill" style={row}>
        {STYLES.map((s) => radio(s, cap(s), (look.style ?? 'tinted') === s, () => set({ style: s }), cap(s), true))}
      </div>
    </div>
  </>
}
