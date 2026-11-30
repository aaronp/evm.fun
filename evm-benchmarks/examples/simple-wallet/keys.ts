// The simple wallet's LocalKeys: generate and import through the vault, the secret for an `import` request typed into its import form.
import type { Address, Hex } from 'viem'
import type { LocalKeys } from '../../packages/wallet-local/src'

type Button = { onclick: null | (() => void) }
/** The import form's parts (DOM elements in the page, plain objects in tests). */
export type ImportForm = { box: { hidden: boolean }; key: { value: string }; error: { textContent: string | null }; ok: Button; cancel: Button }

// ponytail: one import at a time; a second request while the form is open takes it over and the first never answers
const ask = (f: ImportForm) => () => new Promise<Hex | null>(res => {
  f.box.hidden = false
  f.error.textContent = ''
  const done = (k: Hex | null) => () => { f.box.hidden = true; f.key.value = f.error.textContent = ''; f.ok.onclick = f.cancel.onclick = null; res(k) }
  // as the app's checkPrivateKey: a bad or empty key keeps the form open, saying so
  f.ok.onclick = () => {
    const k = f.key.value.trim()
    if (/^0x[0-9a-fA-F]{64}$/.test(k)) done(k as Hex)()
    else f.error.textContent = "That isn't a private key"
  }
  f.cancel.onclick = done(null)
})

export const simpleKeys = (vault: { generate(): Promise<Address>; importKey(k: Hex): Promise<Address> }, form: ImportForm): LocalKeys =>
  ({ generate: () => vault.generate(), import: async () => { const k = await ask(form)(); return k && vault.importKey(k) } })
