// welive.here: a test site that picks a key in a wallet, asks the Chain app for a session on an OpenKeyValueStore for that key,
// then signs through a narrow wallet grant on that contract. It holds no key; it imports only @mychain/signer, the window transport and viem.
import { decodeFunctionResult, encodeFunctionData, parseAbi, toFunctionSelector, type Address, type Hex, type LocalAccount } from 'viem'
import { abiHash, chainClient, createSessions, createWallets, WalletError, type GrantRequest, type SessionRefused, type SessionReply, type SessionRequest, type SigningSession, type Wallet } from '../../packages/signer/src'
import { popupLink, windowWallet, type Link } from '../../packages/wallet-window/src'

/** OpenKeyValueStore's functions: its abiHash is what the app's market matches, so all four, not just set and get. */
export const KV = parseAbi(['function get(string key) view returns (string)', 'function keys() view returns (string[])', 'function remove(string key)', 'function set(string key, string value)'])
const SET = toFunctionSelector('function set(string,string)')

export function buildRequest(key: Address, ttl: number, id: string = crypto.randomUUID()): SessionRequest {
  return { type: 'evmb:session-request', v: 1, id, key, want: { name: 'OpenKeyValueStore', abiHash: abiHash(KV), market: 'open-kv' }, ttl }
}

/** The reply to `pendingId` if it came from the app's origin; anything else is null. */
export function acceptReply(pendingId: string, ev: { origin: string; data: unknown }, appOrigin: string): SessionReply | SessionRefused | null {
  if (ev.origin !== appOrigin) return null
  const d = ev.data as Partial<SessionReply & SessionRefused> | null
  if (!d || d.v !== 1 || d.id !== pendingId) return null
  return d.type === 'evmb:session' || d.type === 'evmb:session-refused' ? (d as SessionReply | SessionRefused) : null
}

/** The wallet grant welive asks for: `key` may sign `set` on the session's contract, and requests on its chain. */
export const grantRequest = (s: SessionReply, key: Address): GrantRequest =>
  ({ chain: s.chain, chainId: 31337, contract: s.contract, functions: [SET], purpose: `welive.here: set values on ${s.contract}`, keys: [key] })

/** Set, get and any write on `chain`, signed by `account` (a session's: the wallet refuses what its grant doesn't cover). */
export function site(node: string, chain: string, account: LocalAccount) {
  const c = chainClient(node, account)
  const write = async (to: Address, data: Hex) => {
    const raw = await account.signTransaction({ type: 'eip1559', chainId: 31337, nonce: await c.nonce(chain), to, gas: 500_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n, data })
    const r = (await c.submit(chain, [raw])).results[0]
    return r.result === 'refused' ? `refused: ${r.reason}` : r.reverted ? `reverted: ${r.reverted}` : `sent in block ${r.block}`
  }
  return {
    write,
    set: (to: Address, k: string, v: string) => write(to, encodeFunctionData({ abi: KV, functionName: 'set', args: [k, v] })),
    get: async (to: Address, k: string) =>
      JSON.stringify(decodeFunctionResult({ abi: KV, functionName: 'get', data: await c.call(chain, to, encodeFunctionData({ abi: KV, functionName: 'get', args: [k] })) })),
  }
}

const cfg = globalThis as { MYCHAIN_URL?: string; SIMPLE_WALLET_URL?: string }
const MYCHAIN_URL = cfg.MYCHAIN_URL ?? 'http://localhost:5174/'
const SIMPLE_WALLET_URL = cfg.SIMPLE_WALLET_URL ?? 'http://localhost:5181/'
const TTL_S = 3600
const WALLET = 'simple-wallet'

type Saved = SessionReply & { key: Address }
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** The Simple wallet over `open`, and whether its window is live now (opened and not closed). */
export function trackedWallet(open: (() => Promise<Link>) & { prime(): void }) {
  let live: Link | undefined
  return { wallet: windowWallet(() => open().then(l => (live = l))), prime: open.prime, live: () => !!live && !live.closed() }
}

/**
 * The page's behaviour over its elements (`$`), a wallet (`prime` opens its popup, in a click), a storage and the approval popup.
 * One popup per click: Connect opens only the approval popup, so the wallet must already be live; Set and Get prime the wallet
 * themselves when the grant must be asked for again.
 */
export function page(d: { $: (id: string) => HTMLElement; wallet: Wallet; live(): boolean; prime(): void; storage?: Store; popup(url: string): Window | null }) {
  const { $ } = d
  const say = (s: string) => { $('out').textContent = s }
  const store = (k: string, v?: string | null) => {
    try { if (v === undefined) return d.storage?.getItem(k) ?? null; if (v === null) d.storage?.removeItem(k); else d.storage?.setItem(k, v) } catch { /* private mode */ }
    return null
  }
  const err = (e: unknown) => e instanceof WalletError ? `wallet refused: ${e.code}${e.message !== e.code ? ` (${e.message})` : ''}` : e instanceof Error ? e.message : String(e)

  const wallets = createWallets()
  wallets.register(WALLET, d.wallet, 'Simple wallet')
  const sessions = createSessions(wallets)
  const picker = $('keys') as HTMLSelectElement
  const key = () => (picker.value || store('welive-key') || undefined) as Address | undefined
  const saved = (): Saved | null => {
    try { const s = JSON.parse(store('welive-session') ?? 'null') as Saved | null; return s && s.expiry * 1000 > Date.now() && s.key === key() ? s : null } catch { return null }
  }
  const show = () => {
    const s = saved()
    $('addr').textContent = key() ?? 'none: Connect wallet first'
    $('status').textContent = s ? `session on ${s.contract} until ${new Date(s.expiry * 1000).toLocaleString()}${sessions.current() ? '' : ' (the wallet asks again on the next Set or Get)'}` : 'no session'
  }
  sessions.onChange(show)
  show()

  // a double click must not ask the wallet twice
  let choosing: Promise<SigningSession> | undefined
  const session = (s: Saved) => sessions.current() ?? (choosing ??= sessions.choose(WALLET, grantRequest(s, s.key)).finally(() => { choosing = undefined }))

  /** A new key ends the grant and the app's session, both for the old key. */
  const pick = () => { if (key() !== store('welive-key')) { sessions.clear(); store('welive-session', null) } store('welive-key', picker.value); show() }
  picker.onchange = pick
  $('wallet').onclick = async () => {
    d.prime()
    try {
      const keys = await d.wallet.keys()
      if (!keys.length) return say('the wallet has no keys: generate one there, then Connect wallet again')
      const was = key()
      picker.replaceChildren(...keys.map(k => new Option(k.label ? `${k.label} ${k.address}` : k.address, k.address)))
      if (was && keys.some(k => k.address === was)) picker.value = was
      pick()
      say('')
    } catch (e) { say(err(e)) }
  }

  const appOrigin = new URL(MYCHAIN_URL).origin
  $('connect').onclick = () => {
    const k = key()
    if (!k || !d.live()) return say('Connect wallet first.') // the grant follows the app's reply, outside this click: the wallet must be open
    const req = buildRequest(k, TTL_S)
    const popup = d.popup(`${MYCHAIN_URL}?approve`)
    if (!popup) return say('popup blocked')
    let sent = false
    const onMsg = async (ev: MessageEvent) => {
      if (ev.origin !== appOrigin || ev.source !== popup) return
      if (!sent && (ev.data as { type?: string })?.type === 'evmb:ready') { sent = true; popup.postMessage(req, appOrigin); return }
      const r = acceptReply(req.id, ev, appOrigin)
      if (!r) return
      removeEventListener('message', onMsg)
      if (r.type !== 'evmb:session') { say(`refused: ${r.reason}`); return show() }
      const s = { ...r, key: k }
      store('welive-session', JSON.stringify(s))
      try { await session(s); say('connected') } catch (e) { say(err(e)) }
      show()
    }
    addEventListener('message', onMsg)
  }
  $('forget').onclick = () => { sessions.clear(); store('welive-session', null); show(); say('') }

  /** Runs `f` with the session; after a reload the grant is asked for again, so the wallet is primed in the click. */
  const run = (f: (w: ReturnType<typeof site>, s: Saved) => Promise<string>) => () => {
    const s = saved()
    if (!s) return Promise.resolve(say('no session: Connect first'))
    if (!sessions.current() && !choosing) d.prime()
    return (async () => {
      try { say(await f(site(s.node, s.chain, (await session(s)).account), s)) } catch (e) { say(err(e)) }
    })()
  }
  const val = (id: string) => ($(id) as HTMLInputElement).value
  $('set').onclick = run((w, s) => w.set(s.contract, val('k'), val('v')))
  $('get').onclick = run((w, s) => w.get(s.contract, val('k')))
  // for the browser check, from the console: `welive.write('0x…')` signs a tx to any contract through the session (data defaults to set("a","1"))
  return { write: (to: Address, data: Hex = encodeFunctionData({ abi: KV, functionName: 'set', args: ['a', '1'] })) => run(w => w.write(to, data))() }
}

if (typeof document !== 'undefined') {
  const w = trackedWallet(popupLink(SIMPLE_WALLET_URL))
  ;(window as unknown as { welive: unknown }).welive = page({
    $: id => document.getElementById(id)!, ...w, storage: (() => { try { return localStorage } catch { return undefined } })(),
    popup: url => window.open(url, 'evmb-approve', 'popup,width=480,height=720'),
  })
}
