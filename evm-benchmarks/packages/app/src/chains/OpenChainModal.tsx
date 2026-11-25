import { useState } from 'react'
import { Modal } from '../shell/Modal'
import { cancelled, text } from '../state'
import { S } from '../theme'
import { openRefusalCopy } from './view'

/** "Open a chain…": add a chain someone shared, by its id (`initialId`: a `?chain=` link's). `onOpen` undefined: the workspace isn't open yet. */
export function OpenChainModal(p: { initialId?: string; onOpen?(id: string): Promise<void>; onClose(): void }) {
  const [id, setId] = useState(p.initialId ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // the raw input goes to onOpen as typed: openShared trims and lowercases it
  const submit = () => {
    setBusy(true)
    p.onOpen!(id).catch((e) => { if (!cancelled(e)) setError(openRefusalCopy(text(e))); setBusy(false) })
  }
  return (
    <Modal title="Open a chain" intro="Paste the id of a chain someone shared with you." error={error}
      confirmLabel="Open chain" canConfirm={!!p.onOpen && !busy && id.trim() !== ''} canClose={!busy} onConfirm={submit} onClose={p.onClose}>
      <label style={S.label}>Chain id
        <input type="text" autoFocus value={id} onChange={(e) => { setId(e.target.value); setError('') }} spellCheck={false} style={S.input} />
      </label>
    </Modal>
  )
}
