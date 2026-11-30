import { decodeFunctionData, parseAbi, type Hex } from 'viem'
import type { Grant, Payload, Scope } from './types'

// Session.approve, local so this package never imports @evmb/contracts
const SESSION_APPROVE = parseAbi(['function approve(address key, bytes32 siteHash, uint64 expiry, bool chainWrite, (address target, bool read, bool write)[] grants)'])

// the only typed data a grant signs: an Action, its domain type derived from `domain` (a caller's EIP712Domain would override it)
const ACTION = JSON.stringify([{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }])

// the longest a session approval may last: the 30-day default plus a day's slack
const MAX_SESSION = 31 * 24 * 3600

const same = (a: unknown, b: string | undefined) => typeof a === 'string' && b !== undefined && a.toLowerCase() === b.toLowerCase()

/** Whether `p` is something a `mode` grant over `scope` may sign: its domain and inner call bind to the scope. */
export function inScope(scope: Scope, mode: Grant['mode'], p: Payload): boolean {
  const { domain, message, types, primaryType } = p.typedData
  if (primaryType !== 'Action' || Object.keys(types).join() !== 'Action' || JSON.stringify(types.Action) !== ACTION) return false
  if (domain.chainId !== scope.chainId) return false
  if (scope.salt !== undefined && !same(domain.salt, scope.salt)) return false
  const data = message.data
  if (typeof data !== 'string' || !data.startsWith('0x')) return false
  if (mode === 'wallet') {
    if (!same(domain.verifyingContract, scope.contract)) return false
    if (data.length < 10) return false
    return !scope.functions || scope.functions.some(f => same(data.slice(0, 10), f))
  }
  if (!same(domain.verifyingContract, scope.session)) return false
  try {
    const { args: [, , expiry, chainWrite, grants] } = decodeFunctionData({ abi: SESSION_APPROVE, data: data as Hex })
    return chainWrite === false && expiry <= BigInt(Math.floor(Date.now() / 1000) + MAX_SESSION) &&
      grants.length >= 1 && grants.every(g => same(g.target, scope.contract))
  } catch { return false }
}
