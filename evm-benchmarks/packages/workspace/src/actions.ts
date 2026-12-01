// Signed actions: an EIP-712 `Action(bytes data,bytes32 nonce,uint64 deadline)` for a KeyGroup's or Session's `act`.
import { recoverTypedDataAddress, toHex, type Abi, type Address, type Hex, type TypedDataDefinition } from 'viem'
import { call, type Reader } from './onboarding'

/** An action waiting for `by`'s signature; `json` is its typed data with `EIP712Domain`, for `cast wallet sign --data` or viem. */
export type PendingAction = { chain: string; by: Address; purpose: string; to: Address; typedData: TypedDataDefinition; json: string }
export type ActionMessage = { data: Hex; nonce: Hex; deadline: number }

const ACTION = { Action: [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] }
const DOMAIN = [
  { name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' }, { name: 'salt', type: 'bytes32' },
]

/** `data` on `to` as an Action for `by` to sign, in `to`'s own EIP-712 domain (read from its `eip712Domain()`); valid an hour. */
export async function pendingAction(f: Reader, chain: string, by: Address, purpose: string, to: Address, abi: Abi, data: Hex): Promise<PendingAction> {
  const [, name, version, chainId, verifyingContract, salt] = await call<[Hex, string, string, bigint, Address, Hex]>(f, by, to, abi, 'eip712Domain')
  return actionFor({ name, version, chainId: Number(chainId), verifyingContract, salt }, chain, by, purpose, data)
}

/** `data` as an Action for `by` to sign in `domain` (a SignedActions contract's, at `domain.verifyingContract`); valid an hour. */
export function actionFor(domain: { name: string; version: string; chainId: number; verifyingContract: Address; salt: Hex }, chain: string, by: Address, purpose: string, data: Hex): PendingAction {
  // numbers, not bigints: JSON, cast and viem all take them (a chain id and a deadline fit)
  const message: ActionMessage = { data, nonce: toHex(crypto.getRandomValues(new Uint8Array(32))), deadline: Math.floor(Date.now() / 1000) + 3600 }
  const typedData = { domain, types: ACTION, primaryType: 'Action', message } as const
  return { chain, by, purpose, to: domain.verifyingContract, typedData, json: JSON.stringify({ ...typedData, types: { EIP712Domain: DOMAIN, ...ACTION } }) }
}

/** Whether `sig` is `p.by`'s signature of `p`'s typed data (a malformed one: false). */
export async function checkSignature(p: PendingAction, sig: Hex): Promise<boolean> {
  // 65 bytes only: OZ's ECDSA refuses EIP-2098 compact (64-byte) signatures on chain
  if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) return false
  try { return (await recoverTypedDataAddress({ ...p.typedData, signature: sig })).toLowerCase() === p.by.toLowerCase() } catch { return false }
}
