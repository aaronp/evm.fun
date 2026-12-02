import { decodeFunctionData, parseAbi, sha256, toBytes, type Hex } from 'viem'
import { isRequest } from './protocol'
import type { Grant, Payload, RequestJson, Scope } from './types'

// Session.approve, local so this package never imports @evmb/contracts
const SESSION_APPROVE = parseAbi(['function approve(address key, bytes32 siteHash, uint64 expiry, bool chainWrite, (address target, bool read, bool write)[] grants)'])

// the only typed data a grant signs: an Action, its domain type derived from `domain` (a caller's EIP712Domain would override it)
const ACTION = JSON.stringify([{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }])

// the longest a session approval may last: the 30-day default plus a day's slack
const MAX_SESSION = 31 * 24 * 3600

const same = (a: unknown, b: string | undefined) => typeof a === 'string' && b !== undefined && a.toLowerCase() === b.toLowerCase()

const selectorOk = (scope: Scope, data: string) => data.length >= 10 && (!scope.functions || scope.functions.some(f => same(data.slice(0, 10), f)))
const contractOk = (scope: Scope, to: unknown) => scope.contract === '*' || same(to, scope.contract)

/** `target`'s path is `/chains/<scope.chain>[/…]` (any chain, or `/chains` itself, for `'*'`), with no dot segments to climb out. */
function targetOk(scope: Scope, target: string): boolean {
  const segs = target.split('?')[0].split('/')
  if (segs[0] !== '' || segs[1] !== 'chains' || segs.some(s => ['.', '..'].includes(s.replace(/%2e/gi, '.')))) return false
  if (scope.chain === '*') return segs.length === 2 || segs[2] !== ''
  return segs[2] === scope.chain
}

/**
 * A narrow grant's (`contract` not `'*'`) request: only what signing for its contract needs, with the body to check: `GET
 * /chains/<chain>/nonce`, `POST /chains/<chain>/submit` (its txs are each signed in scope), and `POST /chains/<chain>/call`
 * whose body's `to` is the contract. A `'*'` grant reads everything its key can (targetOk).
 */
function narrowOk(scope: Scope, r: RequestJson): boolean {
  if (r.body === undefined || scope.chain === '*') return false
  const at = (end: string) => r.target === `/chains/${scope.chain}/${end}`
  if (r.method === 'GET') return at('nonce')
  if (r.method !== 'POST') return false
  if (at('submit')) return true
  if (!at('call')) return false
  try { const b = JSON.parse(r.body) as { to?: unknown }; return same(b?.to, scope.contract as string) } catch { return false }
}
const bodyOk = (r: RequestJson) => r.body === undefined || sha256(toBytes(r.body)).slice(2) === r.bodySha256

/**
 * Whether `p` is something a `mode` grant over `scope` may sign. An Action: its domain and inner call bind to the scope.
 * A transaction: its chainId, its `to` (none = a deploy, needs `deploy`) and selector. A request: its target's chain, a
 * body given hashing to `bodySha256`, and for a narrow grant only nonce, submit and a call to its contract (narrowOk).
 * Session mode signs only a Session.approve Action, and never under a `'*'` scope.
 */
export function inScope(scope: Scope, mode: Grant['mode'], p: Payload): boolean {
  if (mode === 'session' && (p.kind !== 'typed' || scope.contract === '*' || scope.chain === '*')) return false
  if (p.kind === 'transaction') {
    const { tx } = p
    if (tx.chainId !== scope.chainId) return false
    if (tx.to === undefined) return scope.deploy === true
    return contractOk(scope, tx.to) && selectorOk(scope, tx.data)
  }
  if (p.kind === 'request') return isRequest(p.request) && bodyOk(p.request) && targetOk(scope, p.request.target)
    && (scope.contract === '*' || narrowOk(scope, p.request))
  if (p.kind !== 'typed') return false
  const { domain, message, types, primaryType } = p.typedData
  if (primaryType !== 'Action' || Object.keys(types).join() !== 'Action' || JSON.stringify(types.Action) !== ACTION) return false
  if (domain.chainId !== scope.chainId) return false
  if (scope.salt !== undefined && !same(domain.salt, scope.salt)) return false
  const data = message.data
  if (typeof data !== 'string' || !data.startsWith('0x')) return false
  if (mode === 'wallet') return contractOk(scope, domain.verifyingContract) && selectorOk(scope, data)
  if (!same(domain.verifyingContract, scope.session)) return false
  try {
    const { args: [, , expiry, chainWrite, grants] } = decodeFunctionData({ abi: SESSION_APPROVE, data: data as Hex })
    return chainWrite === false && expiry <= BigInt(Math.floor(Date.now() / 1000) + MAX_SESSION) &&
      grants.length >= 1 && grants.every(g => same(g.target, scope.contract))
  } catch { return false }
}
