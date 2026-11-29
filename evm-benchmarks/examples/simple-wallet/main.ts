// A simple browser wallet: holds keys, shows grant and sign requests, answers mychain-wallet/1 on its opener.
import type { Address, Hex } from 'viem'
import { BrowserKeyVault, IndexedDbKeyPersistence, passphraseProvider } from '../../packages/keys/src'
import { localWallet } from '../../packages/wallet-local/src'
import { openerLink, serveWallet } from '../../packages/wallet-window/src'
import { describe } from './describe'
import { simpleKeys } from './keys'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const persistence = new IndexedDbKeyPersistence()
// ponytail: window.prompt as the passphrase dialog; a real one when this needs to look like a product
const provider = passphraseProvider({ persistence, ask: async purpose => prompt(`Passphrase (${purpose})`) })
const store = new BrowserKeyVault({ persistence, provider })

const say = (t: string) => { $('status').textContent = t }
async function show() {
  $('keys').replaceChildren(...(await store.list()).map(a => Object.assign(document.createElement('li'), { innerHTML: `<code>${a}</code>` })))
}
const act = (fn: () => Promise<unknown>) => async () => { try { await fn(); say(''); await show() } catch (e) { say(e instanceof Error ? e.message : String(e)) } }
$('gen').onclick = act(() => store.generate())
$('imp').onclick = act(async () => { await store.importKey($<HTMLInputElement>('pk').value.trim() as Hex); $<HTMLInputElement>('pk').value = '' })

/** A card with Approve / Deny; resolves with `read()` on Approve, `no` on Deny. */
function card<A, N>(title: string, lines: string[], extra: HTMLElement[], read: () => A, no: N): Promise<A | N> {
  return new Promise(res => {
    const el = document.createElement('div')
    el.style.cssText = 'border:1px solid #888;padding:.5rem 1rem;margin:1rem 0'
    const h = document.createElement('b'); h.textContent = title
    const ul = document.createElement('ul')
    for (const l of lines) { const li = document.createElement('li'); li.textContent = l; ul.append(li) }
    const done = (v: A | N) => () => { el.remove(); res(v) }
    const ok = Object.assign(document.createElement('button'), { textContent: 'Approve', onclick: () => done(read())() })
    const deny = Object.assign(document.createElement('button'), { textContent: 'Deny', onclick: done(no) })
    el.append(h, ul, ...extra, ok, ' ', deny)
    $('cards').append(el)
  })
}
const select = (opts: string[]) => {
  const s = document.createElement('select')
  s.append(...opts.map(o => new Option(o)))
  return s
}
const labelled = (name: string, s: HTMLSelectElement) => { const l = document.createElement('label'); l.append(name + ' ', s, ' '); return l }

const wallet = localWallet(store, {
  decide(r, held) {
    const key = select(held), mode = select(r.session ? ['wallet', 'session'] : ['wallet']), policy = select(['auto', 'confirm'])
    return card('Grant request', describe(r), [labelled('key', key), labelled('mode', mode), labelled('policy', policy)],
      () => ({ key: key.value as Address, mode: mode.value as 'wallet' | 'session', policy: policy.value as 'auto' | 'confirm' }), 'deny' as const)
  },
  confirm: (_r, payload, purpose) => card('Sign request', describe({ payload, purpose }), [], () => true, false),
}, localStorage, simpleKeys(
  { generate: () => store.generate().finally(show), importKey: k => store.importKey(k).finally(show) }, // keys added by a request show up too
  { box: $('import-form'), key: $<HTMLInputElement>('import-pk'), error: $('import-error'), ok: $('import-ok'), cancel: $('import-cancel') }))

show()
if (window.opener) serveWallet(wallet, openerLink())
else say('Open this wallet from an app to answer requests.')
