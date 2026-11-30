// The app's one context: the key store, the chosen `me`, the Workspace opened for it, the app's wallets by id, and the
// passphrase and copy-and-paste wallet prompts.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Address, Hex } from 'viem'
import { wasmUrl } from 'revm-wasm/wasm-url' // Vite emits and rewrites this asset URL
import { BrowserKeyVault, IndexedDbKeyPersistence, WrongPassphrase, firstPassphrase, noneProvider, passkeyProvider, passphraseProvider, type KeyVault, type Mechanism } from '@evmb/keys'
import { IndexedDbWorkspaceStorage, Workspace } from '@evmb/workspace'
import { WalletError, type Wallets } from '@mychain/signer'
import type { UnlockPrompt } from './keys/UnlockDialog'
import { loadProtection, protectionLabel, saveProtection } from './keys/protection'
import type { WalletAsk } from './wallets/WalletPrompt'
import { THIS_BROWSER, appWallets, type ManualUi } from './wallets/wallets'

export const WORKER_URL: string = import.meta.env.VITE_WORKER_URL ?? 'http://127.0.0.1:8799'
const ME_KEY = 'evmb-app-me'
const SIMPLE_WALLET_URL: string = import.meta.env.VITE_SIMPLE_WALLET_URL ?? 'http://localhost:5181'
/** the wallet that signs when none is chosen, and holds keys recorded with no wallet id */
export const DEFAULT_WALLET = THIS_BROWSER

export type Notice = { text: string; kind: 'ok' | 'warn' }
export type AppState = {
  workerUrl: string
  keys: BrowserKeyVault
  /** addresses held in this browser */
  held: Address[]
  me?: Address
  /** open for `me`; reopened when `me` changes */
  workspace?: Workspace
  issuer: boolean
  prompt?: UnlockPrompt & { seq: number }
  /** the wallets that sign identity actions, by id (each action passes its "Sign with" choice) */
  wallets: Wallets
  /** call synchronously in the click, before any await, with the wallet about to sign (none: the default): a popup wallet opens then */
  prime(id?: string): void
  /** whether wallet `id` opens in a popup: its keys are read after a Connect (primed in the click) */
  connects(id: string): boolean
  /** how This browser's Generate protects the new key (remembered) */
  protection: Mechanism
  setProtection(m: Mechanism): void
  /** This browser's Import screen, open: answer with the pasted key and its protection (rejects: stays open), or null when closed */
  importAsk?: { answer(a: { key: Hex; m: Mechanism } | null): Promise<void> }
  /** what the copy-and-paste wallet is waiting on */
  walletAsk?: WalletAsk
  notice?: Notice
  setNotice(n: Notice | undefined): void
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
  const [walletAsk, setWalletAsk] = useState<WalletAsk>()
  const [protection, setProtectionState] = useState<Mechanism>(loadProtection)
  const protectionNow = useRef(protection)
  protectionNow.current = protection
  const setProtection = (m: Mechanism) => { protectionNow.current = m; setProtectionState(m); saveProtection(m) }
  const [importAsk, setImportAsk] = useState<AppState['importAsk']>()
  const meNow = useRef(me)
  meNow.current = me

  const core = useMemo(() => {
    const persistence = new IndexedDbKeyPersistence()
    let wrong = false, seq = 0
    const provider = passphraseProvider({
      persistence,
      ask: async (purpose) => {
        const firstRun = firstPassphrase(await persistence.list()) // no passphrase-protected key held yet
        return new Promise<string | null>((res) => {
          answer.current = res
          setPrompt({ purpose, firstRun, error: wrong ? 'Wrong passphrase' : '', busy: false, seq: ++seq })
        })
      },
    })
    const store = new BrowserKeyVault({ persistence, provider, providers: [noneProvider({ persistence }), passkeyProvider({ persistence, rp: { name: 'Chain workspace' } })] })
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
    const keys: KeyVault = {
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
    // This browser's own Import screen (App renders it): open until closed (null) or `make` succeeds; a
    // failure (a cancelled passphrase or passkey sheet among them) goes back to the screen, which stays open
    type Ask<A> = { answer(a: A | null): Promise<void> }
    const screen = <A,>(show: (ask?: Ask<A>) => void, make: (a: A) => Promise<Address>) => () =>
      new Promise<Address | null>((res) => show({
        answer: async (a) => {
          const made = a === null ? null : await unlocked(() => make(a))
          show(undefined)
          res(made)
        },
      }))
    const local = {
      // no screen: the Generate split button's protection (a cancelled passphrase or passkey sheet rejects: Cancelled.)
      generate: () => unlocked(() => store.generate(protectionNow.current)),
      import: screen<{ key: Hex; m: Mechanism }>(setImportAsk, (a) => store.importKey(a.key, a.m)),
      label: (a: Address) => store.mechanismOf(a).then(protectionLabel),
    }
    return { store, keys, unlocked, manual, local, storage: new IndexedDbWorkspaceStorage() }
  }, [])
  const take = () => { const a = answer.current; answer.current = undefined; return a }
  const warn = (e: unknown) => { if (!cancelled(e)) setNotice({ text: text(e), kind: 'warn' }) }
  const use = (a: Address) => { remember(a); setMe(a) }
  // a new key in this browser becomes "You"
  const added = (a: Address) => core.store.list().then((list) => { setHeld(list); use(a) }, warn)
  // the wallets, built once (so a connected popup wallet survives a switch of `me`); this browser reads `me` at each grant
  // (the Workspace, reopened per `me`, caches grants per wallet)
  const { wallets, prime, connects } = useMemo(() => appWallets({
    keys: core.keys, me: () => meNow.current, manual: core.manual, simpleUrl: SIMPLE_WALLET_URL, onAdded: (a) => void added(a),
    local: core.local,
  }), [])

  // First run (no keys yet): generate one, protected with nothing (no prompt); else the last chosen key, or the first held.
  useEffect(() => {
    core.store.list().then(async (list) => {
      setHeld(list)
      const saved = remembered()?.toLowerCase()
      const pick = list.find((a) => a.toLowerCase() === saved) ?? list[0]
      if (pick) return setMe(pick)
      await added(await core.store.generate('none'))
    }).catch(warn)
  }, [])

  useEffect(() => {
    if (!me) return
    let live = true, ws: Workspace | undefined
    // each identity action passes its "Sign with" choice; none: the default
    Workspace.open({ workerUrl: WORKER_URL, keys: core.keys, me, storage: core.storage, wasm: wasmUrl, wallets, defaultWallet: DEFAULT_WALLET }).then((w) => {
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
    wallets, prime: (id) => prime(id ?? DEFAULT_WALLET), connects, walletAsk, protection, setProtection, importAsk,
    choose: use,
    lock: () => core.store.lock(),
    submitPassphrase: (p) => { setPrompt((x) => x && { ...x, busy: true, error: '' }); take()?.(p) },
    cancelPassphrase: () => { take()?.(null); setPrompt(undefined) },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
