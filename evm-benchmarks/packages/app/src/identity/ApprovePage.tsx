import { useEffect, useRef, useState } from 'react'
import type { Abi, Address } from 'viem'
import { compileInWorker } from '@evmb/solc'
import { SignInNeeded, abiHash, type ContractView, type SessionRequest, type Workspace } from '@evmb/workspace'
import { labelOf } from '../apps/group'
import { UnlockDialog } from '../keys/UnlockDialog'
import { cancelled, readError, text, useApp } from '../state'
import { build, useMarket } from '../studio/DeployPage'
import { defaultName, items } from '../studio/catalogue'
import { resolveAbi } from '../studio/resolve'
import { C, FONT, S, short } from '../theme'
import { alert, card, h3, muted, useRun } from './IdentityCard'
import { approve, candidates, durations, receive, refusal, ttlLabel, type Inbox } from './approve'
import { rememberSite } from './view'

export const REFUSED = 'Refused.'
export const CLOSED = 'Closed without approving.'

type Chosen = { contract?: Address; read: boolean; write: boolean; chainWrite: boolean; seconds: number }
/** The picked chain's matching contracts, and whether the request's key is already a member there. */
export type Loaded = { options: ContractView[]; member: boolean; error?: string }

/** an identity read's failure while listing chains: a cancel or a sign-in stops the list (to retry, or to Sign in); else no identity */
export const identityRead = (e: unknown) => { if (cancelled(e) || e instanceof SignInNeeded) throw e; return null }

/** A chain to approve on; `local`: sites reach chains through the server, so its session works after deploy. */
type Pickable = { id: string; name: string; local?: boolean }
/** Every chain whose identity is on (root and local ones too), oldest first, read one at a time (one passphrase prompt). */
export async function identityChains(ws: Pick<Workspace, 'chains' | 'identity'>): Promise<Pickable[]> {
  const list: Pickable[] = []
  for (const c of ws.chains().sort((a, b) => a.createdAt - b.createdAt)) {
    const v = await ws.identity(c.id).catch(identityRead)
    if (v && v !== 'unsupported' && v.on) list.push({ id: c.id, name: c.name, ...(c.status === 'local' && { local: true }) })
  }
  return list
}

const field = { display: 'flex', flexDirection: 'column', gap: 8, margin: 0, padding: 0, border: 0 } as const
const legend = { padding: 0, marginBottom: 8, fontSize: 13, fontWeight: 500, color: C.text } as const
const check = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.ink } as const
const fact = (k: string, v: string, mono = false) => (
  <div style={{ display: 'flex', gap: 12, fontSize: 14 }}>
    <span style={{ flex: '0 0 72px', color: C.muted }}>{k}</span>
    <span style={{ minWidth: 0, overflowWrap: 'anywhere', color: C.ink, ...(mono && { fontFamily: FONT.mono, fontSize: 13 }) }}>{v}</span>
  </div>
)

/**
 * The approval screen, data injected: `request` undefined → waiting. `chains` (with identity on) and `loaded` (for
 * `chain`) undefined while read; `onRetry` set when the chains' read was cancelled, `stopped` when it stopped for sign-in. `onApprove` gets the choice (no `contract`: deploy a new `deployName`); while it runs
 * `busy`, and its failure shows inline as `error`.
 */
export function ApproveForm(p: {
  request?: SessionRequest; origin?: string; chains?: Pickable[]; chain?: string; loaded?: Loaded; deployName?: string
  busy?: boolean; error?: string; stopped?: string; onChain(id: string): void; onApprove(c: Chosen): void; onRefuse(): void; onRetry?(): void
}) {
  const r = p.request
  const choices = durations(r?.ttl ?? 0)
  const [picked, setPicked] = useState<string>()
  const [read, setRead] = useState(true)
  const [write, setWrite] = useState(true)
  const [chainWrite, setChainWrite] = useState(true)
  const [seconds, setSeconds] = useState<number>()
  const busy = !!p.busy
  const opts = p.loaded?.options ?? []
  const valid = (k?: string) => k !== undefined && (k === 'deploy' ? !!p.deployName : opts.some((c) => c.address === k))
  // an existing contract only by an explicit click: the default is a new one, or nothing
  const pick = valid(picked) ? picked : p.deployName ? 'deploy' : undefined
  const secs = seconds ?? choices.find((d) => d.default)!.seconds
  const ok = !busy && !!p.chain && !!p.loaded && !p.loaded.error && pick !== undefined && (read || write)
  const approveIt = () => p.onApprove({ contract: pick === 'deploy' ? undefined : pick as Address, read, write, chainWrite, seconds: secs })

  return (
    <main style={{ fontFamily: FONT.sans, color: C.ink, background: C.bg, minHeight: '100vh', boxSizing: 'border-box', padding: '32px 16px' }}>
      <section aria-label="Approve a session" style={{ ...card, maxWidth: 520, margin: '0 auto' }}>
        {h3('Approve a session')}
        {!r ? muted('Waiting for a request…') : <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {fact('Site', p.origin!)}
            {fact('Key', short(r.key), true)}
            {fact('Asks for', `${r.want.name} · ${short(r.want.abiHash)}`)}
            {fact('For', ttlLabel(r.ttl))}
          </div>
          {p.stopped ? alert(p.stopped)
            : p.onRetry ? <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{muted('Cancelled.')}
              <button type="button" onClick={p.onRetry} className="hov" style={S.secondary()}>Try again</button></div>
            : !p.chains ? muted('Reading your chains…')
            : !p.chains.length ? muted('None of your chains has identity set up. Set it up on a chain’s page first.')
            : <label style={S.label}>Chain
                <select value={p.chain} disabled={busy} onChange={(e) => p.onChain(e.target.value)} style={S.input}>
                  {p.chains.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>}
          {p.chains?.find((c) => c.id === p.chain)?.local && muted('Works after you deploy.')}
          {p.chain && (!p.loaded ? muted('Reading contracts…')
            : p.loaded.error ? alert(p.loaded.error)
            : <>
                {p.loaded.member && <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 10, background: '#FFFAEB', border: '1px solid #FEDF89', color: '#93370D', fontSize: 13, lineHeight: 1.5 }}>
                  This key is already a member of this chain, so it can do what a member can, whatever the session allows.
                </p>}
                {!opts.length && !p.deployName ? muted(`No contract on this chain matches ${r.want.name}.`)
                  : <fieldset style={field}>
                      <legend style={legend}>Contract</legend>
                      {opts.map((c) => <label key={c.address} style={check}>
                        <input type="radio" name="contract" checked={pick === c.address} disabled={busy} onChange={() => setPicked(c.address)} />
                        {labelOf(opts, c.name)} <span style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{short(c.address)}</span>
                      </label>)}
                      {p.deployName && <label style={check}>
                        <input type="radio" name="contract" checked={pick === 'deploy'} disabled={busy} onChange={() => setPicked('deploy')} />
                        Deploy a new {p.deployName}
                      </label>}
                    </fieldset>}
              </>)}
          <fieldset style={field}>
            <legend style={legend}>It may</legend>
            <label style={check}><input type="checkbox" checked={read} disabled={busy} onChange={(e) => setRead(e.target.checked)} />Read</label>
            <label style={check}><input type="checkbox" checked={write} disabled={busy} onChange={(e) => setWrite(e.target.checked)} />Write</label>
            <label style={check}><input type="checkbox" checked={chainWrite} disabled={busy} onChange={(e) => setChainWrite(e.target.checked)} />chain-write
              <span style={{ fontSize: 13, color: C.muted }}>Without it, the session can only read.</span></label>
          </fieldset>
          <fieldset style={field}>
            <legend style={legend}>Duration</legend>
            {choices.map((d) => <label key={d.seconds} style={check}>
              <input type="radio" name="duration" checked={secs === d.seconds} disabled={busy} onChange={() => setSeconds(d.seconds)} />{d.label}
            </label>)}
          </fieldset>
          {alert(p.error ?? '')}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" disabled={busy} onClick={p.onRefuse} className="hov" style={S.secondary(!busy)}>Refuse</button>
            <button type="button" disabled={!ok} aria-busy={busy} onClick={approveIt} style={S.primary(ok)}>Approve</button>
          </div>
        </>}
      </section>
    </main>
  )
}

/**
 * `<app>?approve`: a site's popup. It posts `evmb:ready` to its opener, takes the opener's one session request, and
 * replies only to that origin: the session on Approve, a refusal on Refuse or on close.
 */
export function ApprovePage() {
  const s = useApp()
  const ws = s.workspace
  const [box, setBox] = useState<Inbox>({ seen: new Set() })
  const now = useRef(box)
  now.current = box
  const replied = useRef(false)
  // one reply per request, whatever comes second
  const send = (m: { message: unknown; targetOrigin: string }) => {
    if (replied.current) return
    replied.current = true
    window.opener?.postMessage(m.message, m.targetOrigin)
  }
  useEffect(() => {
    // ready carries nothing, and the site's origin isn't known before its request: the one message not sent to that origin
    window.opener?.postMessage({ type: 'evmb:ready' }, '*')
    const onMessage = (ev: MessageEvent) => setBox((b) => receive(b, ev, window.opener))
    const onUnload = () => { if (now.current.request) send(refusal(now.current, CLOSED)) }
    addEventListener('message', onMessage)
    addEventListener('beforeunload', onUnload)
    return () => { removeEventListener('message', onMessage); removeEventListener('beforeunload', onUnload) }
  }, [])
  const r = box.request

  // chains with identity on, read one at a time (one passphrase prompt), once there's a request
  // (a cancelled passphrase stops the read, to be retried; no current key stops it until Sign in)
  const [chains, setChains] = useState<{ ws: Workspace; list?: Pickable[]; stopped?: string }>()
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!ws || !r) return
    let live = true
    setChains(undefined)
    identityChains(ws).then((list) => { if (live) setChains({ ws, list }) }, (e) => { if (live) setChains({ ws, stopped: e instanceof SignInNeeded ? text(e) : undefined }) })
    return () => { live = false }
  }, [ws, r, tries, s.signins])
  const list = chains?.ws === ws ? chains.list : undefined
  const stopped = chains?.ws === ws ? chains.stopped : undefined
  const retry = chains?.ws === ws && !chains.list && !stopped ? () => setTries((n) => n + 1) : undefined
  const [picked, setPicked] = useState<string>()
  const chain = list?.find((c) => c.id === picked)?.id ?? list?.[0]?.id

  const market = useMarket(!!r?.want.market)
  const item = r?.want.market === undefined ? undefined : items(market.entries, market.url).find((i) => i.id === r.want.market)
  // the picked chain's contracts matching the request (by ABI hash), and whether the key is a member there
  const [loaded, setLoaded] = useState<Loaded & { id: string; ws: Workspace }>()
  useEffect(() => {
    if (!ws || !chain || !r) return
    let live = true
    const set = (o: Loaded) => { if (live) setLoaded({ id: chain, ws, ...o }) }
    ;(async () => {
      const [cs, drafts] = await Promise.all([ws.contracts(chain), ws.drafts()])
      const abis = new Map<string, Abi>()
      for (const c of cs) {
        const got = await resolveAbi(c, { drafts, compile: compileInWorker, marketUrl: market.url }).catch(() => undefined)
        if (got && 'abi' in got) abis.set(c.address, got.abi)
      }
      // an access read the key can't make just shows no warning (one stopped for sign-in stops the load)
      const view = await ws.access(chain).catch((e) => { if (e instanceof SignInNeeded) throw e })
      const k = r.key.toLowerCase()
      const member = !!view && (view.admin.toLowerCase() === k || view.members.some((m) => m.address.toLowerCase() === k))
      set({ options: candidates(r.want, cs, (c) => abis.get(c.address)), member })
    })().catch((e) => set({ options: [], member: false, error: cancelled(e) ? 'Cancelled.' : readError(e, list?.find((c) => c.id === chain)?.name ?? chain) }))
    return () => { live = false }
  }, [ws, chain, r, s.signins])
  const shown = loaded?.id === chain && loaded?.ws === ws ? loaded : undefined

  // a new contract per chain, once: an approve that fails after its deploy reuses it on retry
  const deployed = useRef(new Map<string, Address>())
  const contract = (w: Workspace, id: string, c: Chosen) => async (): Promise<Address> => {
    if (c.contract) return c.contract
    const done = deployed.current.get(id)
    if (done) return done
    const b = await build(item!, market.url)
    if (abiHash(b.abi).toLowerCase() !== r!.want.abiHash.toLowerCase()) throw new Error(`${item!.name} isn’t the ${r!.want.name} the site asks for.`)
    const v = await w.install(id, { name: defaultName(item!.id, (await w.contracts(id)).map((x) => x.name)), abi: b.abi, bytecode: b.bytecode, args: [], recipe: b.recipe })
    deployed.current.set(id, v.address)
    return v.address
  }
  const { busy, error, run } = useRun()
  const onApprove = (c: Chosen) => {
    const w = ws!, id = chain!
    run(() => approve(now.current, { ...c, chain: id, node: w.nodeUrl(id), contract: contract(w, id, c) },
      { approveSession: (x, a, by) => w.approveSession(x, a, by), remember: rememberSite, post: send, now: Date.now }), () => window.close())
  }

  return (
    <>
      <ApproveForm request={r} origin={box.origin} chains={list} chain={chain} loaded={shown} deployName={item?.name}
        busy={busy} error={error} stopped={stopped} onChain={setPicked} onRetry={retry} onApprove={onApprove} onRefuse={() => { send(refusal(now.current, REFUSED)); window.close() }} />
      {s.prompt && <UnlockDialog key={s.prompt.seq} {...s.prompt} onSubmit={s.submitPassphrase} onCancel={s.cancelPassphrase} />}
    </>
  )
}
