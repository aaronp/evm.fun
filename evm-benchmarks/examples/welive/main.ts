// welive.here: a test site that asks the Chain app for a session on an OpenKeyValueStore, then uses only its own key.
import { encodeFunctionData, decodeFunctionResult, type Abi, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { abiHash, type SessionRefused, type SessionReply, type SessionRequest } from '../../packages/node/src/sessions'
import { NodeClient } from '../../packages/node/src/client'
import kv from '../../packages/node/test/fixtures/OpenKeyValueStore.json'

const abi = kv.abi as Abi

export function buildRequest(key: Address, abi: Abi, ttl: number, id: string = crypto.randomUUID()): SessionRequest {
  return { type: 'evmb:session-request', v: 1, id, key, want: { name: 'OpenKeyValueStore', abiHash: abiHash(abi), market: 'open-kv' }, ttl }
}

/** The reply to `pendingId` if it came from the app's origin; anything else is null. */
export function acceptReply(pendingId: string, ev: { origin: string; data: unknown }, appOrigin: string): SessionReply | SessionRefused | null {
  if (ev.origin !== appOrigin) return null
  const d = ev.data as Partial<SessionReply & SessionRefused> | null
  if (!d || d.v !== 1 || d.id !== pendingId) return null
  return d.type === 'evmb:session' || d.type === 'evmb:session-refused' ? (d as SessionReply | SessionRefused) : null
}

const MYCHAIN_URL: string = (globalThis as { MYCHAIN_URL?: string }).MYCHAIN_URL ?? 'http://localhost:5174/'
const TTL_S = 3600

function main() {
  const $ = (id: string) => document.getElementById(id)!
  const say = (s: string) => { $('out').textContent = s }
  const store = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v) } catch { return null } return v }
  const key = (store('welive-key') ?? store('welive-key', generatePrivateKey())) as `0x${string}`
  const account = privateKeyToAccount(key)
  $('addr').textContent = account.address
  const appOrigin = new URL(MYCHAIN_URL).origin
  const session = (): SessionReply | null => {
    try { const s = JSON.parse(localStorage.getItem('welive-session') ?? 'null') as SessionReply | null; return s && s.expiry * 1000 > Date.now() ? s : null } catch { return null }
  }
  const show = () => { const s = session(); $('status').textContent = s ? `session on ${s.contract} until ${new Date(s.expiry * 1000).toLocaleString()}` : 'no session' }
  show()

  $('connect').onclick = () => {
    const req = buildRequest(account.address, abi, TTL_S)
    const popup = window.open(`${MYCHAIN_URL}?approve`, 'evmb-approve', 'popup,width=480,height=720')
    if (!popup) return say('popup blocked')
    let sent = false
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== appOrigin || ev.source !== popup) return
      if (!sent && (ev.data as { type?: string })?.type === 'evmb:ready') { sent = true; popup.postMessage(req, appOrigin); return }
      const r = acceptReply(req.id, ev, appOrigin)
      if (!r) return
      removeEventListener('message', onMsg)
      if (r.type === 'evmb:session') { store('welive-session', JSON.stringify(r)); say('connected') } else say(`refused: ${r.reason}`)
      show()
    }
    addEventListener('message', onMsg)
  }
  $('forget').onclick = () => { try { localStorage.removeItem('welive-session') } catch {} show(); say('') }

  const client = (s: SessionReply) => new NodeClient(s.node, account)
  const run = (f: (s: SessionReply, c: NodeClient) => Promise<string>) => async () => {
    const s = session()
    if (!s) return say('no session: Connect first')
    try { say(await f(s, client(s))) } catch (e) { say(e instanceof Error ? e.message : String(e)) }
  }
  const val = (id: string) => ($(id) as HTMLInputElement).value

  /** Sign `data` to `to` with the session key alone and submit it on the session's chain. */
  const send = async (s: SessionReply, c: NodeClient, to: Address, data: Hex) => {
    const raw = await account.signTransaction({ type: 'eip1559', chainId: 31337, nonce: await c.nonce(s.chain), to, gas: 500_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n, data })
    const r = (await c.submit(s.chain, [raw])).results[0]
    return r.result === 'refused' ? `refused: ${r.reason}` : r.reverted ? `reverted: ${r.reverted}` : `sent in block ${r.block}`
  }
  $('set').onclick = run((s, c) => send(s, c, s.contract, encodeFunctionData({ abi, functionName: 'set', args: [val('k'), val('v')] })))
  // for the browser check, from the console: `welive.write('0x…')` sends a tx to any contract with the session key (data defaults to set("a","1"))
  ;(window as unknown as { welive: unknown }).welive = {
    write: (to: Address, data: Hex = encodeFunctionData({ abi, functionName: 'set', args: ['a', '1'] })) => run((s, c) => send(s, c, to, data))(),
  }
  $('get').onclick = run(async (s, c) => {
    const out = await c.call(s.chain, s.contract, encodeFunctionData({ abi, functionName: 'get', args: [val('k')] }))
    return JSON.stringify(decodeFunctionResult({ abi, functionName: 'get', data: out }))
  })
}

if (typeof document !== 'undefined') main()
