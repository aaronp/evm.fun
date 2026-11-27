// Session keys, pure: the messages a site and the approval page exchange, and the hashes a Session approval is bound to.
import { encodeAbiParameters, isAddress, isHex, keccak256, toBytes, toFunctionSignature, type Abi, type AbiFunction, type Address, type Hex } from 'viem'

export type SessionRequest = { type: 'evmb:session-request'; v: 1; id: string; key: Address; want: { name: string; abiHash: Hex; market?: string }; ttl: number }
export type SessionReply = { type: 'evmb:session'; v: 1; id: string; node: string; chain: string; contract: Address; expiry: number; chainWrite: boolean }
export type SessionRefused = { type: 'evmb:session-refused'; v: 1; id: string; reason: string }

/** Longest session an approval grants (seconds). */
export const MAX_SESSION_S = 30 * 86400

/** keccak256 of the ABI's function signatures `name(type,…)` (canonical tuples), sorted and joined by "\n"; events and the rest are ignored. */
export function abiHash(abi: Abi): Hex {
  const sigs = abi.filter((x): x is AbiFunction => x.type === 'function').map((f) => toFunctionSignature(f)).sort()
  return keccak256(toBytes(sigs.join('\n')))
}

/** The site a session key is bound to: keccak256(abi.encode(origin, key)). */
export function siteHash(origin: string, key: Address): Hex {
  return keccak256(encodeAbiParameters([{ type: 'string' }, { type: 'address' }], [origin, key]))
}

const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** A v1 session request, or null if `data` is anything else. */
export function parseSessionRequest(data: unknown): SessionRequest | null {
  if (!obj(data) || data.type !== 'evmb:session-request' || data.v !== 1) return null
  const { id, key, want, ttl } = data
  if (typeof id !== 'string' || typeof key !== 'string' || !isAddress(key) || !obj(want)) return null
  if (typeof want.name !== 'string' || typeof want.abiHash !== 'string' || !isHex(want.abiHash, { strict: true }) || want.abiHash.length !== 66) return null
  if (want.market !== undefined && typeof want.market !== 'string') return null
  if (typeof ttl !== 'number' || !Number.isSafeInteger(ttl) || ttl <= 0) return null
  return { type: 'evmb:session-request', v: 1, id, key, want: { name: want.name, abiHash: want.abiHash, ...(want.market === undefined ? {} : { market: want.market }) }, ttl }
}
