import { useState } from 'react'
import { checkGroupName, type Group } from '@evmb/workspace'
import { Modal } from '../shell/Modal'
import { S } from '../theme'

/** The prototype's "New group" modal. `onCreate` undefined: the workspace isn't open yet. */
export function NewGroupModal(p: { groups: Group[]; onCreate?(name: string): Promise<void>; onClose(): void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = () => {
    const bad = checkGroupName(p.groups, name)
    if (bad) return setError(bad)
    setBusy(true)
    p.onCreate!(name.trim()).catch((e) => { setError(e instanceof Error ? e.message : String(e)); setBusy(false) })
  }
  return (
    <Modal title="New group" intro="Give a set of contacts access in one go." error={error}
      confirmLabel="Create group" canConfirm={!!p.onCreate && !busy} onConfirm={submit} onClose={p.onClose}>
      <label style={S.label}>Name
        <input type="text" autoFocus value={name} onChange={(e) => { setName(e.target.value); setError('') }} placeholder="e.g. Finance" style={S.input} />
      </label>
    </Modal>
  )
}
