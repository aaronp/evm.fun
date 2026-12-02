// The app's one context: the key store, the current key (one signing session over the app's wallets), the Workspace
// (opened once; it signs through the current session), the app's wallets by id, and the passphrase prompts.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Address, Hex } from 'viem'
import { wasmUrl } from 'revm-wasm/wasm-url' // Vite emits and rewrites this asset URL
import { BrowserKeyVault, IndexedDbKeyPersistence, WrongPassphrase, firstPassphrase, noneProvider, passkeyProvider, passphraseProvider, type KeyVault, type Mechanism } from '@evmb/keys'
import { IndexedDbWorkspaceStorage, SignInNeeded, Workspace } from '@evmb/workspace'
import { WalletError, createSessions, type SigningSession, type Wallets } from '@mychain/signer'
import { openRefusalCopy } from './chains/view'
import type { UnlockPrompt } from './keys/UnlockDialog'
import { currentKey, knownKeys, type KeyPick, type PickerKey } from './keys/current'
import { KeyChooser, chooserRows } from './keys/KeyChooser'
import { formatNav } from './nav'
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
  /** the current key: the last one chosen, in any wallet (also while signed out) */
  me?: Address
  /** the current key and its wallet */
  current?: KeyPick
  /** opened once; it signs through the current key's session, so a switch of key doesn't reopen it */
  workspace?: Workspace
  issuer: boolean
  /** the current key has a session (chosen, and This browser's still unlocked): signed reads run; else they stop with SignInNeeded */
  signedIn: boolean
  /** bumped each time a key is chosen (Sign in, or a switch): the stopped reads run again on it */
  signins: number
  /** open the `Choose a key` chooser (every Sign in button); choosing there makes that key current, its own unlock then */
  signIn(): Promise<void>
  /** the keys known to be held on this device, with their wallet's name: This browser's, then popup wallets' as read */
  known: PickerKey[]
  /** the keys read from each popup wallet so far (This browser's are `held`), for the Current key picker */
  walletKeys: Record<string, Address[]>
  /** read wallet `id`'s keys (call in the click: a popup wallet is primed first) */
  readKeys(id: string): Promise<void>
  /** popup wallet `id`'s keys as just read anywhere (Wallets, a key picker): the Current key picker lists them (others: ignored) */
  noteKeys(id: string, keys: Address[]): void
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
  /** make `p` the current key (call in the click: a popup wallet is primed first); a cancel or failure is a notice */
  choose(p: KeyPick): Promise<void>
  /** name wallet `id` on this device (blank: its own name); `wallets.list()` shows it at once */
  renameWallet(id: string, name: string): void
  /** encrypt This browser's key `a` again under `m` (asks for its current unlock, then the new one) */
  reprotect(a: Address, m: Mechanism): Promise<void>
  /** forget key `a` in this browser (its signer first); when it was the current key, the first remaining one becomes it */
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
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const remember = (p: KeyPick) => { try { localStorage.setItem(ME_KEY, JSON.stringify(p)) } catch {} }
/** the current key last chosen (a bare address, as kept before plan 53: This browser's) */
const remembered = (): KeyPick | undefined => {
  try {
    const v = localStorage.getItem(ME_KEY)
    if (!v) return undefined
    if (v.startsWith('0x')) return { wallet: THIS_BROWSER, key: v as Address }
    const p = JSON.parse(v)
    return typeof p?.wallet === 'string' && typeof p?.key === 'string' ? p : undefined
  } catch { return undefined }
}

/**
 * The handler for a key this browser just generated or imported: re-list the held keys (`list` → `setHeld`); the current
 * key stays (only the Current key picker switches it), except on first run, when there is none yet and the new key is `use`d.
 */
export const keyAdded = (list: () => Promise<Address[]>, setHeld: (l: Address[]) => void, me: () => Address | undefined, use: (a: Address) => void) =>
  (a: Address) => list().then((l) => { setHeld(l); if (!me()) use(a) })

/** The current key after `removed` is forgotten from `held`: unchanged unless it was the one, then the first key left (none: undefined). */
export const afterRemove = (held: Address[], me: Address | undefined, removed: Address): Address | undefined =>
  me && me.toLowerCase() !== removed.toLowerCase() ? me : held.find((a) => a.toLowerCase() !== removed.toLowerCase())

export function AppProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<AppState['prompt']>()
  const [held, setHeld] = useState<Address[]>([])
  // the current key (the last chosen, also while signed out) and its session (none: signed out)
  const [current, setCurrent] = useState<KeyPick>()
  const [session, setSession] = useState<SigningSession>()
  const me = current?.key
  const [workspace, setWorkspace] = useState<Workspace>()
  const [issuer, setIssuer] = useState(false)
  // signed in until the remembered key is resumed, so a `none` key never shows Sign in (a locked one shows it once resumed)
  const [resumed, setResumed] = useState(false)
  const signedIn = !resumed || !!session
  const [signins, setSignins] = useState(0)
  const [walletKeys, setWalletKeys] = useState<Record<string, Address[]>>({})
  // the Sign in chooser, open: the selected row and This browser's keys' protection labels (by lowercase address)
  const [chooser, setChooser] = useState<{ selected?: KeyPick; protections?: Record<string, string> }>()
  const [notice, setNotice] = useState<Notice>()
  const answer = useRef<(p: string | null) => void>(undefined)
  const [protection, setProtectionState] = useState<Mechanism>(loadProtection)
  const protectionNow = useRef(protection)
  protectionNow.current = protection
  const setProtection = (m: Mechanism) => { protectionNow.current = m; setProtectionState(m); saveProtection(m) }
  const [importAsk, setImportAsk] = useState<AppState['importAsk']>()
  const meNow = useRef(me)
  meNow.current = me
  const lockedNow = useRef<() => Promise<void>>(undefined)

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
    // on Lock (or idle): a This browser current key that locked drops its session (Sign in)
    const check = () => void lockedNow.current?.()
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
  // the wallets, built once (so a connected popup wallet survives a switch of key); This browser reads the current key at
  // each grant, preferring it among the keys an action allows
  const [, setRenames] = useState(0)
  const { wallets, prime, connects, rename } = useMemo(() => appWallets({
    keys: core.keys, me: () => meNow.current, simpleUrl: SIMPLE_WALLET_URL, onAdded: (a) => void added(a),
    local: core.local,
  }), [])
  // the one current key: a session over those wallets, which the Workspace signs through
  const { sessions, cur } = useMemo(() => {
    const sessions = createSessions(wallets)
    const cur = currentKey({
      sessions, local: THIS_BROWSER, prime,
      unlock: (a) => core.unlocked(() => core.store.resolve(a, 'Sign in').then((k) => k.withSigner(async () => {}))),
      isOpen: (a) => core.store.isOpen(a).catch(() => false),
    })
    return { sessions, cur }
  }, [])
  lockedNow.current = cur.locked
  useEffect(() => sessions.onChange((x) => { setSession(x); if (!x) setIssuer(false) }), [])
  const picked = (p: KeyPick) => { remember(p); setCurrent(p) }
  // This browser's key `a` as the current key without asking (open: chosen; locked: Sign in). It becomes `current` (and the
  // views mount for it) once resume settles, and a session taken bumps `signins`, so no read runs before it and stays stopped
  const use = (a: Address) => cur.resume(a).then((took) => { if (took) setSignins((n) => n + 1) }, warn)
    .finally(() => { picked({ wallet: THIS_BROWSER, key: a }); setResumed(true) })
  // a new key in this browser is listed; it becomes the current key only on first run (none yet)
  const added = (a: Address) => keyAdded(() => core.store.list(), setHeld, () => meNow.current, (k) => void use(k))(a).catch(warn)
  const labelOf = (id: string) => wallets.list().find((w) => w.id === id)?.label ?? id
  const known = knownKeys(held, walletKeys, THIS_BROWSER, labelOf)
  const noteKeys = (id: string, ks: Address[]) => { if (connects(id)) setWalletKeys((m) => ({ ...m, [id]: ks })) }
  const choose = (p: KeyPick) => cur.choose(p).then(() => { picked(p); setSignins((n) => n + 1) }, warn)

  // First run (no keys yet): generate one, protected with nothing (no prompt); else the last chosen key (another wallet's
  // waits for Sign in: its popup opens only in a click), or the first held.
  useEffect(() => {
    core.store.list().then(async (list) => {
      setHeld(list)
      const saved = remembered()
      if (saved && saved.wallet !== THIS_BROWSER) { picked(saved); return setResumed(true) }
      const pick = list.find((a) => a.toLowerCase() === saved?.key.toLowerCase()) ?? list[0]
      if (pick) return use(pick)
      await added(await core.store.generate('none'))
    }).catch(warn)
  }, [])

  // opened once: every send and signed read goes through the current session, read at each use
  useEffect(() => {
    let live = true, ws: Workspace | undefined
    // each identity action passes its "Sign with" choice; none: the default
    Workspace.open({ workerUrl: WORKER_URL, sessions, storage: core.storage, wasm: wasmUrl, wallets, defaultWallet: DEFAULT_WALLET }).then((w) => {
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
  }, [])

  // reads root as the current key on open, after each choice of key (never prompts: false while signed out); unreachable
  // or refused → not an issuer
  useEffect(() => {
    if (!workspace) return
    let live = true
    workspace.isIssuer().then((i) => { if (live) setIssuer(i) }, () => {})
    return () => { live = false }
  }, [workspace, session, signins])

  const value: AppState = {
    workerUrl: WORKER_URL, keys: core.store, held, me, current, workspace, issuer, prompt, notice, setNotice,
    wallets, prime: (id) => prime(id ?? DEFAULT_WALLET), connects, protection, setProtection, importAsk,
    choose, signedIn, signins, walletKeys, noteKeys,
    readKeys: (id) => {
      prime(id)
      const f = wallets.get(id)
      return (f.ok ? f.wallet.keys() : Promise.resolve([])).then((ks) => noteKeys(id, ks.map((k) => k.address)), warn)
    },
    renameWallet: (id, name) => { rename(id, name); setRenames((n) => n + 1) },
    reprotect: (a, m) => core.unlocked(() => core.store.reprotect(a, m)),
    removeKey: async (a) => {
      await core.store.remove(a)
      const l = await core.store.list()
      setHeld(l)
      const next = afterRemove(l, meNow.current, a)
      if (next && next !== meNow.current) await use(next)
      else if (!next && current?.wallet === THIS_BROWSER && same(current.key, a)) { sessions.clear(); setCurrent(undefined) }
    },
    signIn: async () => {
      setChooser({})
      const f = wallets.get(THIS_BROWSER)
      const ks = f.ok ? await f.wallet.keys().catch(() => []) : []
      const protections = Object.fromEntries(ks.flatMap((k) => (k.label ? [[k.address.toLowerCase(), k.label]] : [])))
      setChooser((c) => c && { ...c, protections })
    },
    known,
    // Lock signs out whatever wallet the current key is in; This browser's keys lock too
    lock: () => { core.store.lock(); sessions.clear() },
    submitPassphrase: (p) => { setPrompt((x) => x && { ...x, busy: true, error: '' }); take()?.(p) },
    cancelPassphrase: () => { take()?.(null); setPrompt(undefined) },
  }
  return (
    <Ctx.Provider value={value}>
      {children}
      {chooser && <KeyChooser rows={chooserRows(known, current)} selected={chooser.selected} protections={chooser.protections}
        onSelect={(selected) => setChooser((c) => c && { ...c, selected })} onClose={() => setChooser(undefined)}
        // in the confirm click: a popup wallet is primed before any await
        onChoose={(p) => { setChooser(undefined); void choose(p) }}
        onWallets={() => {
          setChooser(undefined)
          history.pushState(history.state, '', `${location.pathname}${formatNav({ s: 'wallets', app: THIS_BROWSER }, location.search)}${location.hash}`)
          dispatchEvent(new PopStateEvent('popstate'))
        }} />}
    </Ctx.Provider>
  )
}
