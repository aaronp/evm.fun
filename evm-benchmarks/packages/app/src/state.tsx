// The app's one context: the key store, the chosen `me`, the Workspace opened for it, the chosen wallet, and the
// passphrase and copy-and-paste wallet prompts.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Address, Hex } from 'viem'
import { wasmUrl } from 'revm-wasm/wasm-url' // Vite emits and rewrites this asset URL
import { BrowserKeyStore, IndexedDbKeyPersistence, WrongPassphrase, passphraseProvider, type KeyStore } from '@evmb/keys'
import { IndexedDbWorkspaceStorage, Workspace } from '@evmb/workspace'
import { WalletError, type Wallet } from '@mychain/signer'
import type { UnlockPrompt } from './keys/UnlockDialog'
import type { WalletAsk } from './wallets/WalletPrompt'
import { browserWallet, loadChoice, saveChoice, walletFor, type AppWallet, type ManualUi, type WalletChoice } from './wallets/wallets'

export const WORKER_URL: string = import.meta.env.VITE_WORKER_URL ?? 'http://127.0.0.1:8799'
const ME_KEY = 'evmb-app-me'

export type Notice = { text: string; kind: 'ok' | 'warn' }
export type AppState = {
  workerUrl: string
  keys: BrowserKeyStore
  /** addresses held in this browser */
  held: Address[]
  me?: Address
  /** open for `me`; reopened when `me` changes */
  workspace?: Workspace
  issuer: boolean
  prompt?: UnlockPrompt & { seq: number }
  /** who signs identity actions, as chosen (`walletChoice`); `browser`: this browser's keys, whatever the choice.
   *  Call `wallet.prime?.()` synchronously in the click, before any await. */
  wallet: AppWallet
  browser: Wallet
  walletChoice: WalletChoice
  setWalletChoice(c: WalletChoice): void
  /** what the copy-and-paste wallet is waiting on */
  walletAsk?: WalletAsk
  notice?: Notice
  setNotice(n: Notice | undefined): void
  generate(): Promise<void>
  importKey(k: Hex): Promise<void>
  choose(a: Address): void
  lock(): void
  submitPassphrase(p: string): void
  cancelPassphrase(): void
}

/** exported for tests, which provide a stub state */
export const Ctx = createContext<AppState | null>(null)
export const useApp = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error('useApp outside AppProvider')
  return s
}

/** a passphrase prompt cancelled, or a wallet's prompt closed or denied: the user's choice, nothing to show */
export const cancelled = (e: unknown) => e instanceof Error && e.message === 'cancelled' || e instanceof WalletError && e.code === 'denied'
/** a wallet refusal that carries only its code, as copy (`denied` is shown as nothing: see `cancelled`) */
export const WALLET_COPY: Record<Exclude<WalletError['code'], 'denied'>, string> = {
  'not-found': 'This wallet doesn\'t hold a key this chain allows.',
  'out-of-scope': 'The wallet refused: that isn\'t what it was asked to sign.',
  revoked: 'The wallet\'s permission was withdrawn. Try again.',
  unavailable: 'The wallet isn\'t reachable. Is its window open?',
}
export const text = (e: unknown) =>
  e instanceof WalletError && e.message === e.code && e.code !== 'denied' ? WALLET_COPY[e.code]
    : e instanceof Error ? e.message : String(e)
const remember = (a: Address) => { try { localStorage.setItem(ME_KEY, a) } catch {} }
const remembered = () => { try { return localStorage.getItem(ME_KEY) } catch { return null } }

export function AppProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<AppState['prompt']>()
  const [held, setHeld] = useState<Address[]>([])
  const [me, setMe] = useState<Address>()
  const [workspace, setWorkspace] = useState<Workspace>()
  const [issuer, setIssuer] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const answer = useRef<(p: string | null) => void>(undefined)
  const [walletChoice, setWalletChoice] = useState(loadChoice)
  const [walletAsk, setWalletAsk] = useState<WalletAsk>()

  const core = useMemo(() => {
    const persistence = new IndexedDbKeyPersistence()
    let wrong = false, seq = 0
    const provider = passphraseProvider({
      persistence,
      ask: async (purpose) => {
        const firstRun = (await persistence.list()).length === 0
        return new Promise<string | null>((res) => {
          answer.current = res
          setPrompt({ purpose, firstRun, error: wrong ? 'Wrong passphrase' : '', busy: false, seq: ++seq })
        })
      },
    })
    const store = new BrowserKeyStore({ persistence, provider })
    // Runs fn, re-asking on a wrong passphrase (the dialog stays open, busy, until fn settles).
    // ponytail: one dialog; a second concurrent prompt replaces the first (whose ask then never settles)
    async function unlocked<A>(fn: () => Promise<A>): Promise<A> {
      try {
        for (;;) {
          try { return await fn() } catch (e) {
            if (!(e instanceof WrongPassphrase)) throw e
            wrong = true
          }
        }
      } finally {
        wrong = false
        if (!answer.current) setPrompt(undefined) // else another unlock is waiting on the dialog
      }
    }
    // What the Workspace signs with: every unlock it triggers goes through the dialog.
    const keys: KeyStore = {
      id: store.id,
      list: () => store.list(),
      hasKey: (a) => store.hasKey(a),
      resolve: async (a, purpose) => {
        const scope = await unlocked(() => store.resolve(a, purpose))
        return { withSigner: (fn) => unlocked(() => scope.withSigner(fn)) }
      },
    }
    // the copy-and-paste wallet's dialogs, one at a time (App renders them)
    let asks = 0
    const ask = <A,>(o: (answer: (a?: A) => void) => WalletAsk) => new Promise<A | undefined>((res) =>
      setWalletAsk(o((a) => { setWalletAsk(undefined); res(a) })))
    const manual: ManualUi = {
      choose: (r) => ask((answer) => ({ id: ++asks, kind: 'choose', r, answer })),
      paste: (key, payload, purpose) => ask((answer) => ({ id: ++asks, kind: 'paste', key, payload, purpose, answer })),
    }
    return { store, keys, unlocked, manual, storage: new IndexedDbWorkspaceStorage() }
  }, [])
  // one wallet object per choice and `me` (the Workspace caches grants per wallet)
  const browser = useMemo(() => browserWallet(core.keys, undefined, me), [me])
  const choiceKey = JSON.stringify(walletChoice)
  const wallet = useMemo((): AppWallet => (walletChoice.kind === 'browser' ? browser : walletFor(walletChoice, { keys: core.keys, me, manual: core.manual })), [choiceKey, browser])

  const take = () => { const a = answer.current; answer.current = undefined; return a }
  const warn = (e: unknown) => { if (!cancelled(e)) setNotice({ text: text(e), kind: 'warn' }) }
  const use = (a: Address) => { remember(a); setMe(a) }
  const add = async (make: () => Promise<Address>) => {
    const a = await core.unlocked(make)
    setHeld(await core.store.list())
    use(a)
  }
  const generate = () => add(() => core.store.generate())

  // First run (no keys yet): generate one; else the last chosen key, or the first held.
  useEffect(() => {
    core.store.list().then(async (list) => {
      setHeld(list)
      const saved = remembered()?.toLowerCase()
      const pick = list.find((a) => a.toLowerCase() === saved) ?? list[0]
      if (pick) return setMe(pick)
      await generate()
    }).catch(warn)
  }, [])

  useEffect(() => {
    if (!me) return
    let live = true, ws: Workspace | undefined
    // the default wallet: each identity action passes the chosen one
    Workspace.open({ workerUrl: WORKER_URL, keys: core.keys, me, storage: core.storage, wasm: wasmUrl, wallet: browser }).then((w) => {
      if (!live) return void w.dispose()
      ws = w
      setWorkspace(w)
      // reads root as me (may prompt); unreachable or refused → not an issuer
      w.isIssuer().then((i) => { if (live) setIssuer(i) }, () => {})
    }, (e) => setNotice({ text: `Couldn't open the workspace: ${text(e)}`, kind: 'warn' }))
    return () => {
      live = false
      setWorkspace(undefined)
      setIssuer(false)
      void ws?.dispose()
    }
  }, [me])

  const value: AppState = {
    workerUrl: WORKER_URL, keys: core.store, held, me, workspace, issuer, prompt, notice, setNotice,
    wallet, browser, walletChoice, walletAsk,
    setWalletChoice: (c) => { saveChoice(c); setWalletChoice(c) },
    generate: () => generate().catch(warn),
    importKey: (k) => add(() => core.store.importKey(k)),
    choose: use,
    lock: () => core.store.lock(),
    submitPassphrase: (p) => { setPrompt((x) => x && { ...x, busy: true, error: '' }); take()?.(p) },
    cancelPassphrase: () => { take()?.(null); setPrompt(undefined) },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
