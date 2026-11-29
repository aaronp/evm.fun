import { decodeFunctionData, parseAbi, type Hex } from 'viem'
import type { Grant, Payload, Scope } from './types'

// Session.approve, local so this package never imports @evmb/contracts
const SESSION_APPROVE = parseAbi(['function approve(address key, bytes32 siteHash, uint64 expiry, bool chainWrite, (address target, bool read, bool write)[] grants)'])

const same = (a: unknown, b: string | undefined) => typeof a === 'string' && b !== undefined && a.toLowerCase() === b.toLowerCase()

/** Whether `p` is something a `mode` grant over `scope` may sign: its domain and inner call bind to the scope. */
export function inScope(scope: Scope, mode: Grant['mode'], p: Payload): boolean {
  const { domain, message } = p.typedData
  if (domain.chainId !== scope.chainId) return false
  if (scope.salt !== undefined && !same(domain.salt, scope.salt)) return false
  const data = message.data
  if (typeof data !== 'string' || !data.startsWith('0x')) return false
  if (mode === 'wallet') {
    if (!same(domain.verifyingContract, scope.contract)) return false
    return !scope.functions || scope.functions.some(f => same(data.slice(0, 10), f))
  }
  if (!same(domain.verifyingContract, scope.session)) return false
  try {
    const { args } = decodeFunctionData({ abi: SESSION_APPROVE, data: data as Hex })
    return args[4].every(g => same(g.target, scope.contract))
  } catch { return false }
}
