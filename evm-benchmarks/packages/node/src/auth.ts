// Request auth (ported from spike/cf-chain): EIP-191 personal_sign over method, target, sha256(body), ts, nonce.
// Signing and the message format live in @mychain/signer; the worker recovers the signer here.
import { recoverMessageAddress, type Hex } from 'viem'
import { authMessage } from '@mychain/signer'

export { AUTH_VERSION, canonicalTarget, sha256Hex, signRequest } from '@mychain/signer'
export const SKEW_S = 300

export async function recoverSigner(method: string, url: URL, body: string, a: { ts: string; nonce: string; sig: string }) {
  const message = await authMessage(method, url, body, a.ts, a.nonce)
  return (await recoverMessageAddress({ message, signature: a.sig as Hex })).toLowerCase()
}
