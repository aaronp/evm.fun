// Links: one end of a postMessage channel, plus the origin each message came from.
import { PROTOCOL, WalletError } from '@mychain/signer'

export type Link = { post(m: unknown): void; onMessage(fn: (m: unknown, origin: string) => void): () => void; closed(): boolean; close(): void }
type Listener = (m: unknown, origin: string) => void

/** 128 random bits as hex. */
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')

const isReady = (m: unknown) => (m as { v?: unknown; op?: unknown } | null)?.v === PROTOCOL && (m as { op?: unknown }).op === 'ready'

/**
 * The app's end: opens `url` in a popup and resolves once it says ready. Talks only to that window at that origin.
 * `prime()`, called synchronously in a click, opens the popup then (a popup opened after awaits is blocked) unless a
 * live one exists; the next open takes that primed popup and its `ready`, listened for since the prime.
 */
export function popupLink(url: string): (() => Promise<Link>) & { prime(): void } {
  const origin = new URL(url).origin
  let primed: Promise<Link> | undefined
  let live: Link | undefined
  const connect = () => {
    const p = connectPopup(url, origin)
    p.then(l => { live = l }, () => { if (primed === p) primed = undefined })
    return p
  }
  const open = () => { const p = primed ?? connect(); primed = undefined; return p }
  return Object.assign(open, { prime() { if (!primed && !(live && !live.closed())) primed = connect() } })
}

function connectPopup(url: string, origin: string): Promise<Link> {
  return new Promise((resolve, reject) => {
    const w = window.open(url, 'mychain-wallet', 'popup,width=480,height=720')
    if (!w) return reject(new WalletError('unavailable', 'the wallet window was blocked'))
    const fns = new Set<Listener>()
    let ready = false
    let dead = false // the popup reloaded or navigated away: its page no longer holds our pending ids or grants
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== w) return
      if (ev.origin !== origin || (ready && isReady(ev.data))) { if (ready) dead = true; return }
      if (!ready && isReady(ev.data)) { ready = true; clearInterval(t); resolve(link) }
      fns.forEach(f => f(ev.data, ev.origin))
    }
    const stop = () => { clearInterval(t); removeEventListener('message', onMsg) }
    const link: Link = {
      post: m => w.postMessage(m, origin),
      onMessage: fn => { fns.add(fn); return () => { fns.delete(fn) } },
      closed: () => { if (dead || w.closed) stop(); return dead || w.closed },
      close: () => { stop(); w.close() },
    }
    const t = setInterval(() => { if (w.closed) { stop(); reject(new WalletError('unavailable', 'the wallet window closed')) } }, 250)
    addEventListener('message', onMsg)
  })
}

/** The wallet page's end: talks to window.opener, locked to the first origin it hears from. */
export function openerLink(): Link {
  const opener = window.opener as Window | null
  const fns = new Set<Listener>()
  let origin: string | undefined
  addEventListener('message', ev => {
    if (!opener || ev.source !== opener || ev.origin === 'null' || (origin !== undefined && ev.origin !== origin)) return
    origin = ev.origin
    fns.forEach(f => f(ev.data, ev.origin))
  })
  return {
    // Before the opener has spoken only 'ready' goes out, to any origin: it carries nothing.
    post: m => { const to = origin ?? (isReady(m) ? '*' : undefined); if (opener && to) opener.postMessage(m, to) },
    onMessage: fn => { fns.add(fn); return () => { fns.delete(fn) } },
    closed: () => !opener || opener.closed,
    close: () => window.close(),
  }
}

/** Two linked ends in memory, for tests. The client end accepts only `walletOrigin`, as popupLink does, and a second
 *  `ready` from it closes the link, as a popup reload does. `forge` delivers `m` to one end as if sent from `origin`. */
export function memoryLinks(clientOrigin: string, walletOrigin: string) {
  let closed = false
  let ready = false
  const ends = { client: new Set<Listener>(), wallet: new Set<Listener>() }
  type End = keyof typeof ends
  const forge = (to: End, m: unknown, origin: string) => {
    if (closed) return
    const copy = structuredClone(m)
    setTimeout(() => {
      if (to === 'client' && origin === walletOrigin && isReady(copy)) { if (ready) closed = true; ready = true }
      if (!closed) ends[to].forEach(f => f(copy, origin))
    })
  }
  const end = (mine: End, other: End, from: string, accept?: string): Link => ({
    post: m => forge(other, m, from),
    onMessage: fn => {
      const g: Listener = (m, o) => { if (accept === undefined || o === accept) fn(m, o) }
      ends[mine].add(g)
      return () => { ends[mine].delete(g) }
    },
    closed: () => closed,
    close: () => { closed = true },
  })
  return { client: end('client', 'wallet', clientOrigin, walletOrigin), wallet: end('wallet', 'client', walletOrigin), forge }
}
