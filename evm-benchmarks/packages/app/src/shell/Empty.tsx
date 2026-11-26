import { C } from '../theme'

/** The prototype's empty pane. */
export function Empty(p: { title: string; text: string }) {
  return (
    <div style={{ height: '100%', minHeight: 360, display: 'grid', placeItems: 'center', padding: 32 }}>
      <div style={{ maxWidth: 380, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
        <span style={{ fontSize: 17, fontWeight: 600 }}>{p.title}</span>
        <span style={{ fontSize: 14, lineHeight: 1.5, color: C.muted }}>{p.text}</span>
      </div>
    </div>
  )
}
