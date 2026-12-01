import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Address } from 'viem'
import { SELF_ID, SignInNeeded, type AccessView, type ChainRecord, type CodeSource, type Contact, type ContractView, type Draft, type Group, type IdentityView, type Install, type KeyGroupView, type KeyView, type Ref, type SessionView, type Workspace } from '@evmb/workspace'
import { isApi } from './apis/view'
import { ApiPage } from './apis/ApiPage'
import { AppBar } from './shell/AppBar'
import { Footer } from './shell/Footer'
import { Empty } from './shell/Empty'
import { Nav, navPins, type Pin, type Section } from './shell/Nav'
import type { ProfileProps } from './shell/ProfileMenu'
import { ImportKeyDialog } from './keys/ImportKeyDialog'
import { UnlockDialog } from './keys/UnlockDialog'
import { changeAccess } from './chains/AccessSection'
import { ChainDetail } from './chains/ChainDetail'
import { ChainList, ChainPicker } from './chains/ChainList'
import { DeployModal } from './chains/DeployModal'
import { NewChainModal } from './chains/NewChainModal'
import { OpenChainModal } from './chains/OpenChainModal'
import { ContactDetail } from './contacts/ContactDetail'
import { ContactsList } from './contacts/ContactsList'
import { GroupDetail } from './contacts/GroupDetail'
import { ChainKeysCard } from './identity/IdentityCard'
import { KeyGroupsCard } from './keygroups/KeyGroupsCard'
import { WalletsCard } from './keygroups/WalletsCard'
import { walletRows } from './keygroups/view'
import { keyActions, losesAccess, rereadIdent, showsIdentity, stillSelected } from './identity/view'
import { NewContactModal } from './contacts/NewContactModal'
import { WalletList, WalletPage } from './wallets/WalletsPage'
import { THIS_BROWSER } from './wallets/wallets'
import type { WalletOption } from './wallets/SignWith'
import { NewGroupModal } from './contacts/NewGroupModal'
import { accessOf, grantRef } from './contacts/access'
import { contactRows } from './contacts/view'
import { AppView } from './apps/AppView'
import { AppsPage, useSummaries } from './apps/AppsPage'
import { CollectionView } from './apps/CollectionView'
import { groupApps, place } from './apps/group'
import { InstallDialog } from './apps/InstallDialog'
import { kindOf, type Kind } from './apps/kinds'
import { OnboardingPage } from './onboarding/OnboardingPage'
import { CreatePage, MarketDialog, useMarket } from './studio/DeployPage'
import { EditorPage } from './studio/EditorPage'
import type { NewDraft } from './studio/CreateTab'
import type { Plain } from './onboarding/view'
import { STATUS, afterCreate, afterDeployError, chainFromSearch, deployedNotice, checkChainName, codeFromSearch, linkDialog, refusalCopy } from './chains/view'
import { cancelled, readError, signInCopy, text, useApp, type Notice } from './state'
import { Ribbon } from './walkthrough/Ribbon'
import { rootMovesToAWallet } from './walkthrough/rootMovesToAWallet'
import type { Go } from './walkthrough/types'
import { keyGroupsAcrossWallets } from './walkthrough/keyGroupsAcrossWallets'
import { C, FONT } from './theme'
import type { Panel } from './apps/GearMenu'
import { formatNav, parseNav, refApp, refOf, type Nav as NavState } from './nav'

/** The layout, all state injected: app bar (with `heading`), notice, nav + `aside` + main, footer (with `chain`). */
export function Shell(p: {
  navOpen: boolean; onToggleNav(): void; section: Section; onSection(s: Section): void
  contactCount?: number; chainCount: number; contractCount?: number; walletCount?: number; profile: ProfileProps; workerUrl: string
  /** the selected chain's contracts pinned to the nav */
  pins?: Pin[]
  query?: string; onQuery?(q: string): void
  notice?: Notice; onDismiss?(): void; children?: ReactNode
  heading?: ReactNode; aside?: ReactNode; chain?: { label: string; dot: string }
  /** the walkthrough, above the page */
  ribbon?: ReactNode
  /** false: the app bar offers Sign in (`onSignIn`) */
  signedIn?: boolean; onSignIn?(): void
}) {
  return (
    <div style={{ fontFamily: FONT.sans, color: C.ink, background: C.bg, height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <AppBar navOpen={p.navOpen} onToggleNav={p.onToggleNav} section={p.section} profile={p.profile} heading={p.heading} query={p.query} onQuery={p.onQuery} signedIn={p.signedIn} onSignIn={p.onSignIn} />
      {p.notice && (
        <div role="status" style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 12, padding: '6px 8px 6px 20px', fontSize: 14, fontWeight: 500, ...(p.notice.kind === 'warn' ? { background: '#FFFAEB', color: '#93370D', borderBottom: '1px solid #FEDF89' } : { background: '#ECFDF3', color: '#054F31', borderBottom: '1px solid #ABEFC6' }) }}>
          <span style={{ flex: 1 }}>{p.notice.text}</span>
          <button type="button" onClick={p.onDismiss} className="hov" style={{ minHeight: 32, padding: '0 12px', border: 0, borderRadius: 8, background: 'transparent', font: 'inherit', fontSize: 13, fontWeight: 600, color: 'inherit', cursor: 'pointer' }}>Dismiss</button>
        </div>
      )}
      {p.ribbon}
      <div style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', overflow: 'hidden' }}>
        <Nav open={p.navOpen} section={p.section} contactCount={p.contactCount} chainCount={p.chainCount} contractCount={p.contractCount} walletCount={p.walletCount} pins={p.pins} onPick={p.onSection} />
        {p.aside}
        <main style={{ flex: '1 1 480px', minWidth: 0, overflowY: 'auto', background: C.bg }}>{p.children}</main>
      </div>
      <Footer me={p.profile.me} chain={p.chain?.label} chainDot={p.chain?.dot} workerUrl={p.workerUrl} />
    </div>
  )
}

/** The Contracts pane a URL's navigation opens: an app (and item, panel) on chain `on`. */
const paneOf = (n: NavState) => (n.s === 'contracts' && n.on && n.app ? { id: n.on, kind: 'detail' as const, app: n.app, item: n.item, panel: n.panel, sel: n.sel } : undefined)

/** Why nothing installs on an unfinished chain (the workspace's refusal). */
const UNFINISHED = 'This chain wasn’t created; retry its deploy first.'

/**
 * The app, its views keyed by the current key: a switch of key starts every view afresh (no read for the old key can land
 * on the new one's page), while the Workspace, opened once, stays (it signs through the current session).
 */
export function App() {
  const s = useApp()
  return <Main key={s.current ? `${s.current.wallet}|${s.current.key}` : ''} />
}

function Main() {
  const s = useApp()
  const [navOpen, setNavOpen] = useState(true)
  // navigation lives in the URL (nav.ts): read here on load, written by the effect below, restored on Back/Forward
  const [start] = useState(() => parseNav(location.search))
  const [section, setSection] = useState<Section>(start.s ?? 'chains')
  const [profileOpen, setProfileOpen] = useState(false)
  const [, rerender] = useState(0)
  const [selected, setSelected] = useState<string | undefined>(start.on)
  const [walletSel, setWalletSel] = useState((start.s === 'wallets' && start.app) || THIS_BROWSER)
  const [retrying, setRetrying] = useState(false)
  const [walking, setWalking] = useState(false)
  // plain codes issued in this session (by hash), never persisted
  const [plain] = useState<Plain>(() => new Map())
  // a ?code= link: read once, then dropped from the URL; it opens New chain, and Deploy (filled in) after the create.
  // a ?chain= link: the same; it opens Open a chain, filled in.
  const [linkCode, setLinkCode] = useState(() => codeFromSearch(location.search))
  const [dialog, setDialog] = useState(() => linkDialog(linkCode, chainFromSearch(location.search)))
  useEffect(() => {
    const u = new URL(location.href)
    if (!u.searchParams.has('code') && !u.searchParams.has('chain')) return
    u.searchParams.delete('code')
    u.searchParams.delete('chain')
    history.replaceState(history.state, '', u)
  }, [])
  // bumped to re-read the contracts (after an install), and all after sign-in
  const [reread, setReread] = useState({ contracts: 0, signin: 0 })
  // after Sign in (not an action's own unlock, whose re-read follows its write) the reads that stopped run again; an
  // identity read that stopped is forgotten, so Show keys offers it again
  useEffect(() => {
    if (!s.signins) return
    setReread((r) => ({ contracts: r.contracts + 1, signin: r.signin + 1 }))
    setIdent((x) => (x?.error || x?.groupsError ? undefined : x))
  }, [s.signins])
  // the selected chain's access (any chain: its ChainAccess), read once per chain and current key: a shared one's canRead, then access (one prompt at a time)
  const [access, setAccess] = useState<{ id: string; ws: Workspace; readable?: boolean; view?: AccessView; error?: string }>()
  useEffect(() => s.workspace?.onChange(() => rerender((n) => n + 1)), [s.workspace])

  const ws = s.workspace
  // a key drawer's Used on: re-read after each Sign in (a switch of the current key starts the views afresh)
  const keyUse = useMemo(() => ws && ((a: Address) => ws.keyUse(a)), [ws, s.signins])
  const chains = (ws?.chains() ?? []).sort((a, b) => a.createdAt - b.createdAt)
  const chain = chains.find((c) => c.id === selected)
  const shownId = section === 'chains' && chain && showsIdentity(chain.status) ? chain.id : undefined
  const isShared = chain?.status === 'shared'
  // chain `id`'s name, for a read's error (Sign in to read <name>.)
  const nameOf = (w: Workspace, id: string) => w.chains().find((c) => c.id === id)?.name ?? id
  useEffect(() => {
    if (!ws || !shownId) return
    let live = true
    const set = (o: { readable?: boolean; view?: AccessView; error?: string }) => { if (live) setAccess({ id: shownId, ws, ...o }) }
    set({})
    // a deployed chain: no canRead (another key's may refuse the access read, shown as its error)
    ;(isShared ? ws.canRead(shownId) : Promise.resolve(undefined)).then(async (readable) => {
      set({ readable })
      if (readable !== false) {
        const view = await ws.access(shownId)
        set({ readable, view })
        if (live) remember(ws, shownId, view)
      }
    }).catch((e) => set({ error: cancelled(e) ? undefined : readError(e, nameOf(ws, shownId)) }))
    return () => { live = false }
  }, [ws, shownId, reread.signin])
  const shared = access && access.id === shownId && access.ws === ws ? access : undefined
  // a deployed chain is followed (kept in sync) while its page is open; signed out it stops (its page says Sign in), and
  // follows again after sign-in
  const [followOut, setFollowOut] = useState<{ id: string; ws: Workspace }>()
  const followId = section === 'chains' && chain?.status === 'deployed' ? chain.id : undefined
  useEffect(() => {
    if (!ws || !followId) return
    setFollowOut(undefined)
    return ws.follow(followId, (st) => { if (st === 'signed-out') setFollowOut({ id: followId, ws }) })
  }, [ws, followId, reread.signin])
  const followError = chain && followOut?.id === chain.id && followOut.ws === ws ? signInCopy(chain.name) : undefined
  // the selected chain's identity and (once on) sessions, per chain and Workspace (key): read after its access view on
  // the chain page (so no prompt of its own), or on the You page's Show keys; a read for another chain or key is dropped
  // a chain's identity as read, with the wallets that may sign for its keys (`signers.keys`) and sessions (`signers.sessions`)
  // and its key groups (`groups`, or the `groupsError` their read gave)
  type Ident = { v?: IdentityView | null | 'unsupported'; sessions?: SessionView[]; signers?: { keys: WalletOption[]; sessions: WalletOption[] }; groups?: KeyGroupView[]; groupsError?: string; error?: string }
  const [ident, setIdent] = useState<{ id: string; ws: Workspace } & Ident>()
  // the latest loadIdentity: an older one's results are dropped (a re-read started before a write mustn't land after it)
  const identGen = useRef(0)
  const loadIdentity = (w: Workspace, id: string) => {
    const gen = ++identGen.current
    const mine = (x?: { id: string; ws: Workspace }) => gen === identGen.current && x?.id === id && x.ws === w
    // each step keeps the groups shown until their re-read lands (Wallets and Key groups stay as they were)
    const set = (o: Ident) => setIdent((x) => (mine(x) ? { id, ws: w, groups: x!.groups, ...o } : x))
    setIdent((x) => rereadIdent(x, id, w))
    // a cancelled passphrase forgets the read, so Show keys offers it again; unread signers: no Sign with (the default signs)
    w.identity(id).then(async (v) => {
      set({ v })
      if (v === 'unsupported' || !v) return
      const [keys, sessions] = await Promise.all([w.signers(id, v.keyGroup), w.signers(id, v.sessions)]).catch((): [WalletOption[], WalletOption[]] => [[], []])
      const signers = { keys, sessions }
      set({ v, signers })
      const groups = await w.keyGroups(id).then((groups) => ({ groups }), (e) => ({ groups: undefined, groupsError: readError(e, nameOf(w, id)) }))
      set({ v, signers, ...groups })
      if (v.on) set({ v, signers, ...groups, sessions: await w.sessions(id) })
    })
      .catch((e) => (cancelled(e) ? setIdent((x) => (mine(x) ? undefined : x)) : set({ error: readError(e, nameOf(w, id)) })))
  }
  const accessRead = shared?.view !== undefined
  useEffect(() => { if (ws && shownId && accessRead) loadIdentity(ws, shownId) }, [ws, shownId, accessRead])
  const identOf = (id: string) => (ident?.id === id && ident.ws === ws ? ident : undefined)
  // a wallet's keys, for Add key: primed first, in the click that chose it
  // a wallet's name as listed here, else its id
  const labelOf = (id: string) => s.wallets.list().find((w) => w.id === id)?.label ?? id
  // (a popup wallet's, as read, also go to the Current key picker)
  const keysOf = (id: string) => {
    s.prime(id)
    const f = s.wallets.get(id)
    return (f.ok ? f.wallet.keys() : Promise.resolve([])).then((ks) => { s.noteKeys(id, ks.map((k) => k.address)); return ks })
  }
  // New chain's ＋ New key: wallets that generate without a popup (This browser, with its remembered protection)
  const generatorOf = (id: string) => { const f = s.wallets.get(id); return f.ok && !s.connects(id) ? f.wallet.generator : undefined }
  const newKey = async (id: string) => { const g = generatorOf(id)!; return (await g.generate({ algorithm: g.algorithms[0]! })).address }
  // a key's wallet as the Wallet columns show and count it: the recorded id (even one no longer registered), else the default; an unregistered key's is unknown (—)
  const shownWallet = (k: KeyView) => (k.registered === false ? '—' : k.walletId || ws!.walletOf(k))
  // ...by its label, else its id
  const walletLabel = (k: KeyView) => { const id = shownWallet(k); return s.wallets.list().find((x) => x.id === id)?.label ?? id }
  // set up identity, add or remove a key, revoke a session (signed through the wallet chosen in Sign with, primed first
  // thing in the click: a popup wallet opens then, not after the awaits): then re-read it all
  // (rejects with the message to show) (only while that chain and key are still selected: a slow write mustn't reset the newly selected chain's identity)
  const selectedNow = useRef<{ id?: string; ws?: Workspace }>({})
  selectedNow.current = { id: chain?.id, ws }
  const identityChange = (id: string) => async <T,>(fn: (w: Workspace) => Promise<T>): Promise<T> => {
    const w = ws!
    const r = await fn(w)
    if (stillSelected({ id, ws: w }, selectedNow.current)) loadIdentity(w, id)
    return r
  }
  // after removing this device's own key: re-read the chain's access, so its page shows the (now refused) read, not a stale view
  const rereadAccess = (w: Workspace, id: string) => w.access(id).then((view) => setAccess((a) => (a?.id === id && a.ws === w ? { ...a, view } : a)))
    .catch((e) => setAccess((a) => (a?.id === id && a.ws === w ? { id, ws: w, error: readError(e, nameOf(w, id)) } : a)))
  // Remove a key from chain `id`'s group `group` (default `me`); this device's own key from `me`: then re-read the chain's access
  const removeKeyOf = (id: string) => async (key: Address, by?: string, group?: Address) => {
    const w = ws!
    const v = identOf(id)?.v
    await keyActions(id, identityChange(id), s.prime).remove(key, by, group)
    if (losesAccess(key, s.me, group, typeof v === 'object' ? v?.keyGroup : undefined)) await rereadAccess(w, id)
  }
  // every access view read so far, per Workspace (key), for the Has access to cards (Contacts never reads one itself)
  // a read or grant that finishes after a key switch (w is no longer ws) is dropped, so it can't clear or pollute the new key's views
  const [seen, setSeen] = useState<{ ws: Workspace; views: Map<string, AccessView> }>()
  const current = useRef(ws)
  current.current = ws
  const remember = (w: Workspace, id: string, view: AccessView) => {
    if (w === current.current) setSeen((x) => ({ ws: w, views: new Map(x?.ws === w ? x.views : []).set(id, view) }))
  }
  const views = new Map(chains.flatMap((c) => { const view = seen?.ws === ws && seen.views.get(c.id); return view ? [[c.id, { name: c.name, view }] as const] : [] }))
  // the selected chain's contracts, read once each time the Contracts view opens on it (a shared chain's is a full download)
  const [contracts, setContracts] = useState<{ id: string; list?: ContractView[]; error?: string }>()
  const contractsId = section === 'contracts' ? chain?.id : undefined
  useEffect(() => setContracts(undefined), [ws])
  useEffect(() => {
    if (!ws || !contractsId) return
    let live = true
    const set = (o: { list?: ContractView[]; error?: string }) => { if (live) setContracts({ id: contractsId, ...o }) }
    // a re-read of the same chain keeps the list shown (an open app stays open) until the new one lands
    setContracts((x) => (x?.id === contractsId ? x : { id: contractsId }))
    ws.contracts(contractsId).then((list) => set({ list }), (e) => set({ error: cancelled(e) ? undefined : readError(e, nameOf(ws, contractsId)) }))
    return () => { live = false }
  }, [ws, contractsId, reread.contracts])
  const listed = chain && contracts?.id === chain.id ? contracts : undefined
  const contractCount = chain && listed?.list?.length
  // whether I may install on the selected chain (its ChainAccess says I'm an admin; a cloud chain's is a signed read) and,
  // if not, the chain's reason (adminRefusal); `admin`: its ChainAccess says I'm an admin (You: Admin); re-read after sign-in and after a change on the chain (a key added to admins)
  const [can, setCan] = useState<{ id: string; ws: Workspace; ok?: boolean; admin?: boolean; why?: string }>()
  const adminId = chain?.id
  useEffect(() => {
    if (!ws || !adminId) return
    let live = true
    ws.adminOf(adminId).then((v) => {
      // an unfinished chain has no node to install on, whoever its admin is
      const unfinished = ws.chains().find((c) => c.id === adminId)?.status === 'unfinished'
      if (live) setCan({ id: adminId, ws, ok: v.ok && !unfinished, admin: v.ok, why: v.ok ? (unfinished ? UNFINISHED : undefined) : ws.adminRefusal(v) })
    // a failed read says why (signed out: Sign in to add, below), not that I lack permission
    }, (e) => { if (live) setCan({ id: adminId, ws, ok: cancelled(e) ? undefined : false, why: cancelled(e) || e instanceof SignInNeeded ? undefined : readError(e, ws.chains().find((c) => c.id === adminId)?.name ?? adminId) }) })
    return () => { live = false }
  }, [ws, adminId, reread.signin, reread.contracts])
  const mineNow = can && can.id === chain?.id && can.ws === ws ? can : undefined
  // whether the selected chain's Aliases keeps display metadata (plan 42): Rename, icon & position and the arrows; false on an older one or a failed read
  const [metaOk, setMetaOk] = useState<{ id: string; ws: Workspace; ok: boolean }>()
  useEffect(() => {
    if (!ws || !contractsId) return
    let live = true
    const id = contractsId
    ws.metaSupported(id).then((ok) => { if (live) setMetaOk({ id, ws, ok }) }, () => { if (live) setMetaOk({ id, ws, ok: false }) })
    return () => { live = false }
  }, [ws, contractsId, reread.signin, reread.contracts])
  const meta = metaOk && metaOk.id === chain?.id && metaOk.ws === ws ? metaOk.ok : undefined
  const canInstall = mineNow?.ok
  // why I can't install, in one precedence: the chain's reason, else Sign in to add (signed out), else no Deploy permission
  const denied = canInstall === false ? mineNow?.why ?? (s.signedIn ? `You don’t have Deploy permission on ${chain!.name}.` : 'Sign in to add') : undefined
  // the current marketplace index: Available lists it, and installed market contracts take their kind from it
  const market = useMarket(section === 'contracts')
  const [marketOpen, setMarketOpen] = useState(false)
  // + Install: the kind whose dialog is open, for the chain it was opened on
  const [installing, setInstalling] = useState<{ id: string; kind: Kind }>()
  const summaries = useSummaries(ws, chain, listed?.list)
  // the Contracts pane (the apps grid when unset), for the chain it was opened on: Create your own, a draft in the
  // editor, or an app (a single's alias, a collection's kind id or `other`) and, in a collection, an instance's alias
  // (an instance's or single's gear panel: `panel`)
  const [pane, setPane] = useState<{ id: string; kind: 'create' } | { id: string; kind: 'editor'; draft: Draft } | { id: string; kind: 'detail'; app: string; item?: string; panel?: Panel; sel?: string }
    | undefined>(() => paneOf(start))
  const shown = pane && pane.id === chain?.id ? pane : undefined
  // the open app and, in a collection, the open instance (a missing app or item: the level above)
  const detail = shown?.kind === 'detail' ? shown : undefined
  // market.entries (not the market object, new each render) keys the memo
  const apps = useMemo(() => listed?.list && groupApps(listed.list, market), [listed?.list, market.url, market.entries])
  const openApp = detail ? apps?.find((e) => e.app === detail.app) : undefined
  const openContract = !openApp ? undefined : 'single' in openApp ? openApp.single : openApp.collection.find((c) => c.name === detail?.item)
  // open `alias` on chain `id`: a single as its app, else in its collection (`sel`: its row to select)
  const setOpened = (id: string, alias: string, sel?: string) => setPane({ id, kind: 'detail', ...place(listed?.list ?? [], alias, market), sel })
  // the walkthrough's Onboarding step: root's Onboarding, opened by its alias once root's list is read
  const [toOnboarding, setToOnboarding] = useState(false)
  const onSection = (x: Section) => { setSection(x); setPane(undefined); setToOnboarding(false) }
  useEffect(() => {
    if (!toOnboarding || chain?.id !== 'root') return
    if (listed?.error) return setToOnboarding(false)
    if (!listed?.list) return
    setToOnboarding(false)
    const c = listed.list.find((x) => kindOf(x, market)?.id === 'onboarding')
    if (c) setPane({ id: 'root', kind: 'detail', ...place(listed.list, c.name, market) })
  }, [toOnboarding, chain?.id, listed?.list, listed?.error])
  // this browser's drafts, read each time Create your own opens
  const [drafts, setDrafts] = useState<Draft[]>([])
  useEffect(() => { if (ws && shown?.kind === 'create') ws.drafts().then(setDrafts, () => setDrafts([])) }, [ws, shown?.kind])
  const newDraft = (id: string) => async (d: NewDraft) => setPane({ id, kind: 'editor', draft: await ws!.saveDraft(d) })
  const deleteDraft = (id: string) => ws!.deleteDraft(id).then(() => setDrafts((l) => l.filter((d) => d.id !== id)), (e) => s.setNotice({ text: text(e), kind: 'warn' }))
  // install, then add it to the list as the chain now has it, say so and open it
  const installed = (c: ChainRecord, v: ContractView) => {
    setContracts((l) => (l?.id === c.id && l.list ? { ...l, list: [...l.list, v] } : l))
    s.setNotice({ text: `Deployed “${v.name}” to ${c.name}.`, kind: 'ok' })
    setPane((q) => (q?.id === c.id && q.kind !== 'detail' ? { id: c.id, kind: 'detail', ...place([v], v.name, market) } : q))
  }
  const installOn = (c: ChainRecord) => async (x: Install) => installed(c, await ws!.install(c.id, x))
  // the Install dialog's install (one or more contracts, e.g. Policy's whole bundle) and Add API: say so, re-read the list
  // and open it once the list has it (until then the current view stays, so the grid doesn't flash)
  const installedKind = (c: ChainRecord, name: string) => {
    const w = ws!
    setInstalling(undefined)
    s.setNotice({ text: `Deployed “${name}” to ${c.name}.`, kind: 'ok' })
    w.contracts(c.id).then((list) => {
      if (w !== current.current) return
      setContracts((l) => (l?.id === c.id ? { id: c.id, list } : l))
      setPane((q) => (q === undefined || q.id === c.id ? { id: c.id, kind: 'detail', ...place(list, name, market) } : q))
    }, (e) => { if (!cancelled(e)) s.setNotice({ text: readError(e, c.name), kind: 'warn' }) })
  }
  // Uninstall: drop it from the list shown now, back to its collection (the grid if it was the last or a single), then re-read
  const uninstalled = (c: ChainRecord, name: string) => {
    const left = (listed?.list ?? []).filter((x) => x.name !== name)
    setContracts((l) => (l?.id === c.id && l.list ? { ...l, list: l.list.filter((x) => x.name !== name) } : l))
    setPane((q) => (q?.kind === 'detail' && q.item && groupApps(left, market).some((e) => e.app === q.app) ? { id: q.id, kind: 'detail', app: q.app } : undefined))
    setReread((r) => ({ ...r, contracts: r.contracts + 1 }))
  }
  // Who has access: add or remove, then show the fresh access (and my role) if that chain and key are still the ones read
  const changeAccessOf = (id: string) => async (address: string, role?: 'read' | 'write') => {
    const w = ws!
    const view = await changeAccess(w, id, address, role)
    setAccess((a) => (a?.id === id && a.ws === w ? { ...a, view } : a))
    remember(w, id, view)
  }
  // Who has access: a contact or group, then the fresh access and the Grant notice
  const grantOf = (id: string) => async (ref: Ref, role: 'read' | 'write') => {
    const w = ws!
    const r = await grantRef(w, id, ref, role, people?.contacts ?? [], people?.groups ?? [], s.held)
    setAccess((a) => (a?.id === id && a.ws === w ? { ...a, view: r.view } : a))
    remember(w, id, r.view)
    s.setNotice({ text: r.notice, kind: r.failed ? 'warn' : 'ok' })
  }
  // contacts and groups, read when the Workspace opens and after each create
  const [book, setBook] = useState<{ ws: Workspace; contacts: Contact[]; groups: Group[] }>()
  const loadContacts = (w: Workspace) => w.contacts().then((b) => setBook({ ws: w, ...b }), (e) => s.setNotice({ text: text(e), kind: 'warn' }))
  useEffect(() => { if (ws) void loadContacts(ws) }, [ws])
  const people = book?.ws === ws ? book : undefined
  const [contactSel, setContactSel] = useState<Ref | undefined>(start.s === 'contacts' ? refOf(start.app) : undefined)
  const [contactQuery, setContactQuery] = useState('')
  const [adding, setAdding] = useState<'contact' | 'group'>()
  // the selected contact or group; You when nothing (or something since deleted) is selected
  const found = contactSel && (contactSel.kind === 'contact' ? people?.contacts : people?.groups)?.find((x) => x.id === contactSel.id)
  const sel: Ref = found ? contactSel! : { kind: 'contact', id: SELF_ID }
  const pickedContact = sel.kind === 'contact' ? people?.contacts.find((c) => c.id === sel.id) : undefined
  const pickedGroup = sel.kind === 'group' ? people?.groups.find((g) => g.id === sel.id) : undefined
  // save, then re-read the book; rejects with the message to show
  const reload = async (fn: () => Promise<unknown>) => { const w = ws!; await fn(); await loadContacts(w) }
  const removed = (name: string) => { setContactSel(undefined); s.setNotice({ text: `Deleted ${name}.`, kind: 'ok' }) }
  const created = async (ref: Ref) => { await loadContacts(ws!); setAdding(undefined); setContactSel(ref) }
  const createContact = async (name: string, kind: 'person' | 'device') =>
    created({ kind: 'contact', id: (await ws!.saveContact({ kind, name, source: 'manual', keys: [], url: '', urlKeys: [] })).id })
  const createGroup = async (name: string) => created({ kind: 'group', id: (await ws!.saveGroup({ name, members: [] })).id })
  // the URL: clicks push an entry; the first write (load) and a dropped missing level replace it
  const pane_ = pane?.kind === 'detail' && pane.id === selected ? pane : undefined
  const nav: NavState = { s: section, on: selected, ...(section === 'contracts' ? { app: pane_?.app, item: pane_?.item, panel: pane_?.panel, sel: pane_?.sel }
    : section === 'wallets' ? { app: walletSel } : section === 'contacts' && contactSel ? { app: refApp(contactSel) } : {}) }
  const navKey = formatNav(nav, '')
  const how = useRef<'push' | 'replace'>('replace')
  useEffect(() => {
    const q = formatNav(nav, location.search)
    if (q !== location.search) history[how.current === 'push' ? 'pushState' : 'replaceState'](history.state, '', `${location.pathname}${q}${location.hash}`)
    how.current = 'push'
  }, [navKey])
  // Back/Forward: the entry's navigation (already in the URL, so nothing is written)
  useEffect(() => {
    const restore = () => {
      how.current = 'replace'
      const n = parseNav(location.search)
      setSection(n.s ?? 'chains'); setSelected(n.on); setPane(paneOf(n)); setToOnboarding(false)
      if (n.s === 'wallets') setWalletSel(n.app || THIS_BROWSER)
      if (n.s === 'contacts') setContactSel(refOf(n.app))
    }
    addEventListener('popstate', restore)
    return () => removeEventListener('popstate', restore)
  }, [])
  // a level that doesn't exist (a link, or Back to something since gone) drops to the one above, once its data has loaded:
  // a chain once the Workspace is open; an app or item once the chain's contracts and the market index are read
  useEffect(() => {
    const drop = ws && selected && !chain ? () => setSelected(undefined)
      : section === 'contracts' && detail && listed?.list && market.loaded
        ? (!openApp ? () => setPane(undefined)
          : !openContract && (detail.item || detail.panel) ? () => setPane({ id: detail.id, kind: 'detail', app: detail.app }) : undefined)
      : section === 'contacts' && contactSel && people && !found ? () => setContactSel(undefined)
      : section === 'wallets' && !s.wallets.list().some((x) => x.id === walletSel) ? () => setWalletSel(THIS_BROWSER)
      : undefined
    if (!drop) return
    how.current = 'replace'
    drop()
  })
  const deploying = dialog?.kind === 'deploy' ? chains.find((c) => c.id === dialog.id) : undefined
  const openNew = () => { setSection('chains'); setDialog({ kind: 'new' }) }
  const openShared = () => { setSection('chains'); setDialog({ kind: 'open' }) }
  const pick = (id: string) => { setSection('chains'); setSelected(id) }
  const openWallet = (id: string) => { setSection('wallets'); setWalletSel(id) }
  const manageKeys = () => openWallet(THIS_BROWSER)
  // a walkthrough step's page: You (with root's keys), root, root's Key groups card, root's Onboarding, This browser's wallet, or the chain list
  const go = (g: Go) => {
    setPane(undefined); setToOnboarding(false)
    if (g === 'you') { setSection('contacts'); setContactSel(undefined); setSelected('root') }
    else if (g === 'root') pick('root')
    // ponytail: scrolls only if the card has rendered by the next frame (root's identity may still be loading)
    else if (g === 'key-groups') { pick('root'); requestAnimationFrame(() => document.querySelector('section[aria-label="Key groups"]')?.scrollIntoView({ block: 'start' })) }
    else if (g === 'wallets') manageKeys()
    else if (g === 'onboarding') { setSection('contracts'); setSelected('root'); setToOnboarding(true) }
    else { setSection('chains'); setSelected(undefined) }
  }

  const create = async (name: string, desc: string, gov: { wallet: string; key: Address; name: string }) => {
    s.prime(gov.wallet) // in the click: a popup wallet opens now
    const c = await ws!.createChain(name, desc, gov)
    setSelected(c.id)
    s.setNotice({ text: `Created “${c.name}”. It’s local until you deploy it.`, kind: 'ok' })
    setDialog(afterCreate(linkCode, c.id))
    setLinkCode(undefined)
  }
  const open = async (id: string) => {
    const c = await ws!.openShared(id)
    setDialog(undefined)
    setSection('chains')
    setSelected(c.id)
    s.setNotice({ text: `Added “${c.name}”.`, kind: 'ok' })
  }
  const forget = (id: string) => {
    ws!.forget(id).then(() => setSelected(undefined), (e) => s.setNotice({ text: text(e), kind: 'warn' }))
  }
  // closes this chain's Deploy only, not a dialog opened since
  const closeDeploy = (id: string) => setDialog((d) => (d?.kind === 'deploy' && d.id === id ? undefined : d))
  const deploy = (id: string) => async (src: CodeSource) => {
    try {
      const c = await ws!.deploy(id, src)
      closeDeploy(id)
      s.setNotice({ text: deployedNotice(c.name), kind: 'ok' })
    } catch (e) {
      if (!afterDeployError(ws!.chains().find((c) => c.id === id)?.status).close) throw e
      closeDeploy(id)
    }
  }
  const save = async (id: string, name: string, desc: string) => {
    const bad = checkChainName(chains, name, id)
    if (bad) throw new Error(bad)
    await ws!.renameChain(id, name.trim(), desc.trim())
    s.setNotice({ text: 'Saved.', kind: 'ok' })
  }
  const retry = (id: string) => {
    setRetrying(true)
    ws!.retryDeploy(id).then(
      (c) => s.setNotice({ text: deployedNotice(c.name), kind: 'ok' }),
      (e) => { if (text(e) !== 'cancelled') s.setNotice({ text: refusalCopy(text(e)), kind: 'warn' }) },
    ).finally(() => setRetrying(false))
  }

  return (
    <>
      <Shell
        navOpen={navOpen} onToggleNav={() => setNavOpen(!navOpen)} section={section} onSection={onSection}
        contactCount={people && people.contacts.length + people.groups.length}
        chainCount={s.workspace?.chains().length ?? 0} contractCount={contractCount} walletCount={s.wallets.list().length} workerUrl={s.workerUrl}
        pins={listed?.list && navPins(chain?.id, listed.list, market)}
        query={contactQuery} onQuery={setContactQuery}
        notice={s.notice} onDismiss={() => s.setNotice(undefined)} signedIn={s.signedIn} onSignIn={() => void s.signIn()}
        ribbon={walking && <Ribbon walkthroughs={[rootMovesToAWallet, keyGroupsAcrossWallets]} ws={ws} wallets={s.wallets} me={s.me} onGo={go} onExit={() => setWalking(false)} />}
        heading={<ChainPicker chains={chains} selected={chain} admin={mineNow?.admin} role={shared?.view?.me} onPick={(id) => { setSelected(id); setPane(undefined); setToOnboarding(false) }} onNew={openNew} onClear={() => setSelected(undefined)} />}
        aside={section === 'contacts'
          ? <ContactsList sections={contactRows(people?.contacts ?? [], people?.groups ?? [], s.held, contactQuery)} selected={sel}
              onPick={setContactSel} onNewContact={() => setAdding('contact')} onNewGroup={() => setAdding('group')} />
          : section === 'wallets'
          ? <WalletList wallets={s.wallets.list()} selected={walletSel} onPick={setWalletSel} />
          : section === 'chains'
          ? <ChainList chains={chains} selected={chain?.id} onPick={pick} onNew={openNew} onOpen={openShared} />
          : undefined}
        chain={chain && { label: `${chain.name} · ${STATUS[chain.status].label}`, dot: STATUS[chain.status].dot }}
        profile={{
          open: profileOpen, me: s.me, meLabel: s.current && labelOf(s.current.wallet), onToggle: () => setProfileOpen(!profileOpen),
          keys: [...s.held.map((key) => ({ wallet: THIS_BROWSER, key })), ...Object.entries(s.walletKeys).flatMap(([wallet, ks]) => ks.map((key) => ({ wallet, key })))]
            .map((k) => ({ ...k, label: labelOf(k.wallet) })),
          unread: s.wallets.list().filter((w) => s.connects(w.id) && !s.walletKeys[w.id]),
          onRead: (id) => void s.readKeys(id),
          onChoose: (p) => void s.choose(p), onLock: s.lock,
          onWalkthroughs: () => setWalking(true),
        }}
      >
        {section === 'contacts' && people && (pickedContact
          ? <ContactDetail key={pickedContact.id} contact={pickedContact} contacts={people.contacts} groups={people.groups} held={s.held} access={accessOf({ kind: 'contact', id: pickedContact.id }, views, people.contacts, people.groups, s.held)}
              onSave={(c) => reload(() => ws!.saveContact(c))} onSaveGroup={(g) => reload(() => ws!.saveGroup(g))} onFetch={() => reload(() => ws!.fetchKeys(pickedContact.id))}
              onDelete={() => reload(() => ws!.removeContact(pickedContact.id)).then(() => removed(pickedContact.name))}
              onOpenChain={pick} onNotice={s.setNotice} onManageKeys={manageKeys}
              chainKeys={chain && showsIdentity(chain.status) && (
                <ChainKeysCard key={chain.id} chain={chain.name} identity={identOf(chain.id)?.v} error={identOf(chain.id)?.error} me={s.me}
                  signers={identOf(chain.id)?.signers?.keys} wallets={s.wallets.list()} onKeys={keysOf} walletLabel={walletLabel}
                  onLoad={identOf(chain.id) ? undefined : () => loadIdentity(ws!, chain.id)}
                  onAdd={keyActions(chain.id, identityChange(chain.id), s.prime).add}
                  onRemove={removeKeyOf(chain.id)} />)} />
          : pickedGroup
          ? <GroupDetail key={pickedGroup.id} group={pickedGroup} contacts={people.contacts} groups={people.groups} held={s.held} access={accessOf({ kind: 'group', id: pickedGroup.id }, views, people.contacts, people.groups, s.held)}
              onSave={(g) => reload(() => ws!.saveGroup(g))} onDelete={() => reload(() => ws!.removeGroup(pickedGroup.id)).then(() => removed(pickedGroup.name))} onOpenChain={pick} />
          : <Empty title="Nothing selected" text="Pick a contact or group from the list." />)}
        {section === 'chains' && (chain
          ? <ChainDetail key={chain.id} chain={chain} me={s.me} admin={mineNow?.admin} refusal={mineNow?.why} busy={retrying} onSave={(n, d) => save(chain.id, n, d)} onDeploy={() => setDialog({ kind: 'deploy', id: chain.id })} onRetry={() => retry(chain.id)}
              role={shared?.view?.me} readable={shared?.readable} error={shared?.error ?? followError} onForget={() => forget(chain.id)}
              access={shared?.view} onAccess={changeAccessOf(chain.id)}
              contacts={people?.contacts} groups={people?.groups} held={s.held} onGrant={grantOf(chain.id)}
              identity={identOf(chain.id)} onSetupIdentity={() => identityChange(chain.id)((w) => w.setupIdentity(chain.id))}
              onRevokeSession={keyActions(chain.id, identityChange(chain.id), s.prime).revoke}
              keyGroups={<>
                <WalletsCard rows={walletRows(s.wallets.list(), identOf(chain.id)?.groupsError ? [] : identOf(chain.id)?.groups, shownWallet)} onKeys={keysOf} onOpen={openWallet} />
                <KeyGroupsCard chain={chain.name} groups={identOf(chain.id)?.groups} error={identOf(chain.id)?.groupsError} me={s.me} denied={denied}
                  wallets={s.wallets.list()} walletOf={shownWallet} onKeys={keysOf} signersOf={(g) => ws!.signers(chain.id, g)}
                  onCreate={async (name, first) => { await identityChange(chain.id)((w) => w.createKeyGroup(chain.id, name, first)) }}
                  onAdd={(g, raw, name, kw, by) => keyActions(chain.id, identityChange(chain.id), s.prime).add(raw, name, kw, by, g)}
                  onRemove={(g, key, by) => removeKeyOf(chain.id)(key, by, g)}
                  onRemoveGroup={(name) => identityChange(chain.id)((w) => w.removeKeyGroup(chain.id, name))} />
              </>} />
          : <Empty title="No chain selected" text="Create a chain, or pick one from the list." />)}
        {section === 'wallets' && (() => {
          const w = s.wallets.list().find((x) => x.id === walletSel)
          const f = s.wallets.get(walletSel)
          if (!w || !f.ok) return <Empty title="Nothing selected" text="Pick a wallet from the list." />
          const read = chain && showsIdentity(chain.status) ? identOf(chain.id) : undefined
          return <WalletPage key={w.id} id={w.id} label={w.label} wallet={f.wallet} connects={s.connects(w.id)} prime={() => s.prime(w.id)} onKeys={(ks) => s.noteKeys(w.id, ks.map((k) => k.address))}
            protection={w.id === THIS_BROWSER ? { value: s.protection, onChange: s.setProtection } : undefined}
            onDelete={w.id === THIS_BROWSER ? s.removeKey : undefined}
            onRename={(name) => s.renameWallet(w.id, name)}
            onReprotect={w.id === THIS_BROWSER ? s.reprotect : undefined} keyUse={keyUse}
            chain={chain?.name} groups={read?.groupsError ? undefined : read?.groups} groupsError={read?.groupsError}
            onLoadGroups={chain && showsIdentity(chain.status) && !read ? () => loadIdentity(ws!, chain.id) : undefined} />
        })()}
        {section === 'contracts' && (shown?.kind === 'create'
          ? <CreatePage key={chain!.id} market={market} drafts={drafts} onBack={() => setPane(undefined)} onNewDraft={newDraft(chain!.id)}
              onOpenDraft={(draft) => setPane({ id: chain!.id, kind: 'editor', draft })} onDeleteDraft={deleteDraft} />
          : shown?.kind === 'editor'
          ? <EditorPage key={shown.draft.id} chain={chain!} installed={listed?.list ?? []} canInstall={canInstall} denied={denied} draft={shown.draft}
              onSave={(d) => ws!.saveDraft(d)} onInstall={installOn(chain!)} onBack={() => setPane({ id: chain!.id, kind: 'create' })} />
          : openApp && 'collection' in openApp && !openContract
          ? <CollectionView key={`${chain!.id}/${openApp.app}`} entry={openApp} summaries={summaries} canInstall={canInstall} denied={denied} signedOut={!s.signedIn} onBack={() => setPane(undefined)}
              onOpen={(item) => setPane({ id: chain!.id, kind: 'detail', app: openApp.app, item })} onNew={() => openApp.kind && setInstalling({ id: chain!.id, kind: openApp.kind })} />
          : !openContract
          ? <AppsPage chain={chain} installed={listed?.list} error={listed?.error} market={market} canInstall={canInstall} denied={denied} summaries={summaries}
              onOpen={(app) => setPane({ id: chain!.id, kind: 'detail', app })} onInstall={(kind) => setInstalling({ id: chain!.id, kind })}
              onCreate={() => setPane({ id: chain!.id, kind: 'create' })} onMarket={() => setMarketOpen(true)} />
          : <AppView key={`${chain!.id}/${openContract.name}`} ws={ws!} chain={chain!} c={openContract} kind={kindOf(openContract, market)} installed={listed?.list ?? []} meta={meta}
              collection={openApp && 'collection' in openApp ? { title: openApp.title, onOpen: () => setPane({ id: chain!.id, kind: 'detail', app: openApp.app }) } : undefined}
              market={market} canAdd={canInstall} denied={denied} panel={detail?.panel} onPanel={(panel) => setPane({ ...detail!, panel, sel: undefined })}
              // the view's drawer: opening pushes, a selection that's gone is dropped with replace (the view knows when its rows are read)
              sel={detail?.sel} onSel={(sel, replace) => setPane((q) => {
                if (q?.kind !== 'detail' || q.sel === sel) return q
                if (replace) how.current = 'replace'
                return { ...q, sel }
              })}
              // an Onboarding (found by recipe; only root's issues the codes the server accepts) and an HTTP API open on their pages, which need this app's state
              body={kindOf(openContract, market)?.id === 'onboarding'
                ? <OnboardingPage workspace={ws} issuer={s.issuer} notRoot={chain!.id !== 'root'} plain={plain} onNotice={s.setNotice} prime={s.prime} chainName={chain!.name} contract={openContract.address} />
                : isApi(openContract) ? <ApiPage ws={ws!} chain={chain!} contract={openContract} origin={s.workerUrl} me={s.me} contacts={people?.contacts} groups={people?.groups} held={s.held} />
                : undefined}
              onBack={() => setPane(undefined)} onOpen={(alias, sel) => setOpened(chain!.id, alias, sel)} rereadAccess={() => rereadAccess(ws!, chain!.id)} onInstalled={(name) => installedKind(chain!, name)}
              onUninstalled={(name) => uninstalled(chain!, name)} onChanged={() => setReread((r) => ({ ...r, contracts: r.contracts + 1 }))}
              onStudio={(d) => newDraft(chain!.id)(d).catch((e) => s.setNotice({ text: text(e), kind: 'warn' }))} />)}
      </Shell>
      {dialog?.kind === 'new' && <NewChainModal chains={chains} wallets={s.wallets.list()} current={s.current} popup={s.connects} onKeys={keysOf}
        generators={s.wallets.list().map((w) => w.id).filter((id) => generatorOf(id))} onNewKey={newKey} protection={{ value: s.protection, onChange: s.setProtection }} onCreate={ws && create} onClose={() => { setDialog(undefined); setLinkCode(undefined) }} />}
      {dialog?.kind === 'open' && <OpenChainModal initialId={dialog.id} onOpen={ws && open} onClose={() => setDialog(undefined)} />}
      {deploying && <DeployModal key={deploying.id} chain={deploying} issuer={s.issuer} initialCode={dialog?.kind === 'deploy' ? dialog.code : undefined} onDeploy={deploy(deploying.id)} onClose={() => setDialog(undefined)} />}
      {adding === 'contact' && <NewContactModal contacts={people?.contacts ?? []} onCreate={ws && people && createContact} onClose={() => setAdding(undefined)} />}
      {adding === 'group' && <NewGroupModal groups={people?.groups ?? []} onCreate={ws && people && createGroup} onClose={() => setAdding(undefined)} />}
      {section === 'contracts' && chain && installing?.id === chain.id && (
        <InstallDialog key={`${chain.id}:${installing.kind.source}:${installing.kind.id}`} kind={installing.kind} chain={chain} installed={listed?.list ?? []} market={market}
          onDone={(name) => installedKind(chain, name)} onClose={() => setInstalling(undefined)} />)}
      {marketOpen && <MarketDialog url={market.url} error={market.error} onUrl={market.setUrl} onClose={() => setMarketOpen(false)} />}
      {s.importAsk && <ImportKeyDialog onClose={() => void s.importAsk!.answer(null)} onImport={(key, m) => s.importAsk!.answer({ key, m })} />}
      {s.prompt && <UnlockDialog key={s.prompt.seq} {...s.prompt} onSubmit={s.submitPassphrase} onCancel={s.cancelPassphrase} />}
    </>
  )
}
