// The app's one context: the key store, the chosen `me`, the Workspace opened for it, the app's wallets by id, and the
// passphrase prompts.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Address, Hex } from 'viem'
import { wasmUrl } from 'revm-wasm/wasm-url' // Vite emits and rewrites this asset URL
import { BrowserKeyVault, IndexedDbKeyPersistence, WrongPassphrase, firstPassphrase, noneProvider, passkeyProvider, passphraseProvider, type KeyVault, type Mechanism } from '@evmb/keys'
import { IndexedDbWorkspaceStorage, SignInNeeded, Workspace } from '@evmb/workspace'
import { WalletError, type Wallets } from '@mychain/signer'
import { openRefusalCopy } from './chains/view'
import type { UnlockPrompt } from './keys/UnlockDialog'
import { loadProtection, protectionLabel, saveProtection } from './keys/protection'
import { THIS_BROWSER, appWallets } from './wallets/wallets'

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
  /** "You" is open (unlocked, or protected with nothing): signed reads run; else they stop with SignInNeeded */
  signedIn: boolean
  /** bumped by each Sign in that unlocked (not by an action's own unlock): the stopped reads run again on it */
  signins: number
  /** unlock "You" once (purpose `Sign in`); a cancel or failure is a notice, never a rejection */
  signIn(): Promise<void>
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
  notice?: Notice
  setNotice(n: Notice | undefined): void
  choose(a: Address): void
  /** name wallet `id` on this device (blank: its own name); `wallets.list()` shows it at once */
  renameWallet(id: string, name: string): void
  /** encrypt This browser's key `a` again under `m` (asks for its current unlock, then the new one) */
  reprotect(a: Address, m: Mechanism): Promise<void>
  /** forget key `a` in this browser (its signer first); when it was "You", the first remaining key becomes "You" */
  removeKey(a: Address): Promise<void>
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
/** where a stopped read was: the copy shown with a Sign in button */
const signInCopies = new Set([new SignInNeeded().message])
export const signInCopy = (chain: string) => { const t = `Sign in to read ${chain}.`; signInCopies.add(t); return t }
/** whether `t` is a `signInCopy` made here (or SignInNeeded's own message): shown with a Sign in button */
export const isSignInCopy = (t: string) => signInCopies.has(t)
/** a read's error as shown for chain `chain`: SignInNeeded as `signInCopy`, a refusal as `openRefusalCopy` */
export const readError = (e: unknown, chain: string) => (e instanceof SignInNeeded ? signInCopy(chain) : openRefusalCopy(text(e)))
const remember = (a: Address) => { try { localStorage.setItem(ME_KEY, a) } catch {} }
const remembered = () => { try { return localStorage.getItem(ME_KEY) } catch { return null } }

/**
 * The handler for a key this browser just generated or imported: re-list the held keys (`list` → `setHeld`); "You" stays
 * (only the profile menu switches it), except on first run, when there is none yet and the new key is `use`d.
 */
export const keyAdded = (list: () => Promise<Address[]>, setHeld: (l: Address[]) => void, me: () => Address | undefined, use: (a: Address) => void) =>
  (a: Address) => list().then((l) => { setHeld(l); if (!me()) use(a) })

/** The "You" after `removed` is forgotten from `held`: unchanged unless it was the one, then the first key left (none: undefined). */
export const afterRemove = (held: Address[], me: Address | undefined, removed: Address): Address | undefined =>
  me && me.toLowerCase() !== removed.toLowerCase() ? me : held.find((a) => a.toLowerCase() !== removed.toLowerCase())

export function AppProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<AppState['prompt']>()
  const [held, setHeld] = useState<Address[]>([])
  const [me, setMe] = useState<Address>()
  const [workspace, setWorkspace] = useState<Workspace>()
  const [issuer, setIssuer] = useState(false)
  // assumed open until checked, so a `none` key never shows Sign in (a locked one shows it once checked)
  const [signedIn, setSignedIn] = useState(true)
  const [signins, setSignins] = useState(0)
  const [notice, setNotice] = useState<Notice>()
  const answer = useRef<(p: string | null) => void>(undefined)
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
    // whether `me` is open now (never prompts): on choose, after each unlock, and on Lock (or idle)
    const check = () => {
      const a = meNow.current
      const set = (o: boolean) => { if (meNow.current !== a) return; setSignedIn(o); if (!o) setIssuer(false) }
      if (a) store.isOpen(a).then(set, () => set(false))
    }
    const store = new BrowserKeyVault({ onLock: check, persistence, provider, providers: [noneProvider({ persistence }), passkeyProvider({ persistence, rp: { name: 'Chain workspace' } })] })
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
        check()
        if (!answer.current) setPrompt(undefined) // else another unlock is waiting on the dialog
      }
    }
    // What the Workspace signs with: every unlock it triggers goes through the dialog.
    const keys: KeyVault = {
      id: store.id,
      list: () => store.list(),
      hasKey: (a) => store.hasKey(a),
      isOpen: (a) => store.isOpen(a),
      resolve: async (a, purpose) => {
        const scope = await unlocked(() => store.resolve(a, purpose))
        return { withSigner: (fn) => unlocked(() => scope.withSigner(fn)) }
      },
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
    return { store, keys, unlocked, check, local, storage: new IndexedDbWorkspaceStorage() }
  }, [])
  const take = () => { const a = answer.current; answer.current = undefined; return a }
  const warn = (e: unknown) => { if (!cancelled(e)) setNotice({ text: text(e), kind: 'warn' }) }
  const use = (a: Address) => { remember(a); setMe(a) }
  // a new key in this browser is listed; it becomes "You" only on first run (no "You" yet)
  const added = (a: Address) => keyAdded(() => core.store.list(), setHeld, () => meNow.current, use)(a).catch(warn)
  // the wallets, built once (so a connected popup wallet survives a switch of `me`); this browser reads `me` at each grant
  // (the Workspace, reopened per `me`, caches grants per wallet)
  const [, setRenames] = useState(0)
  const { wallets, prime, connects, rename } = useMemo(() => appWallets({
    keys: core.keys, me: () => meNow.current, simpleUrl: SIMPLE_WALLET_URL, onAdded: (a) => void added(a),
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
    core.check()
    let live = true, ws: Workspace | undefined
    // each identity action passes its "Sign with" choice; none: the default
    Workspace.open({ workerUrl: WORKER_URL, keys: core.keys, me, storage: core.storage, wasm: wasmUrl, wallets, defaultWallet: DEFAULT_WALLET }).then((w) => {
      if (!live) return void w.dispose()
      ws = w
      setWorkspace(w)
    }, (e) => setNotice({ text: `Couldn't open the workspace: ${text(e)}`, kind: 'warn' }))
    return () => {
      live = false
      setWorkspace(undefined)
      setIssuer(false)
      void ws?.dispose()
    }
  }, [me])

  // reads root as me on open, after each Sign in, and when an action's unlock signs in (never prompts: false while signed
  // out); unreachable or refused → not an issuer
  useEffect(() => {
    if (!workspace) return
    let live = true
    workspace.isIssuer().then((i) => { if (live) setIssuer(i) }, () => {})
    return () => { live = false }
  }, [workspace, signedIn, signins])

  const value: AppState = {
    workerUrl: WORKER_URL, keys: core.store, held, me, workspace, issuer, prompt, notice, setNotice,
    wallets, prime: (id) => prime(id ?? DEFAULT_WALLET), connects, protection, setProtection, importAsk,
    choose: use, signedIn, signins,
    renameWallet: (id, name) => { rename(id, name); setRenames((n) => n + 1) },
    reprotect: (a, m) => core.unlocked(() => core.store.reprotect(a, m)),
    removeKey: async (a) => {
      await core.store.remove(a)
      const l = await core.store.list()
      setHeld(l)
      const next = afterRemove(l, meNow.current, a)
      if (next && next !== meNow.current) use(next)
    },
    signIn: async () => {
      if (!me) return
      await core.unlocked(() => core.store.resolve(me, 'Sign in').then((k) => k.withSigner(async () => {})))
        .then(() => setSignins((n) => n + 1), warn)
    },
    lock: () => core.store.lock(),
    submitPassphrase: (p) => { setPrompt((x) => x && { ...x, busy: true, error: '' }); take()?.(p) },
    cancelPassphrase: () => { take()?.(null); setPrompt(undefined) },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
