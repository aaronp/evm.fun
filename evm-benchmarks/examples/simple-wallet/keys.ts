// The simple wallet's LocalKeys: generate and import through the vault, the secret for an `import` request typed into its import form.
import type { Address, Hex } from 'viem'
import type { LocalKeys } from '../../packages/wallet-local/src'

type Button = { onclick: null | (() => void) }
/** The import form's parts (DOM elements in the page, plain objects in tests). */
export type ImportForm = { box: { hidden: boolean }; key: { value: string }; ok: Button; cancel: Button }

// ponytail: one import at a time; a second request while the form is open takes it over and the first never answers
const ask = (f: ImportForm) => () => new Promise<Hex | null>(res => {
  f.box.hidden = false
  const done = (k: Hex | null) => () => { f.box.hidden = true; f.key.value = ''; f.ok.onclick = f.cancel.onclick = null; res(k) }
  f.ok.onclick = () => done(f.key.value.trim() as Hex)()
  f.cancel.onclick = done(null)
})

export const simpleKeys = (vault: { generate(): Promise<Address>; importKey(k: Hex): Promise<Address> }, form: ImportForm): LocalKeys =>
  ({ generate: () => vault.generate(), importKey: k => vault.importKey(k), importUi: ask(form) })
