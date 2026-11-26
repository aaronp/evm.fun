// Root's Onboarding read from a synced root Follower: who issues, and the codes with their grants.
import { decodeErrorResult, decodeFunctionResult, encodeFunctionData, zeroAddress, type Abi, type Address, type Hex } from 'viem'
import { AllowList, ChainAccess, Onboarding } from '@evmb/contracts'
import type { Follower } from '@evmb/node'

export type CodeView = {
  hash: Hex; label: string; issuer: Address; issuedAt: number; expiresAt: number; uses: number; usesLeft: number
  status: 'active' | 'used' | 'expired' | 'revoked'; grants: { by: Address; chainId: string; at: number }[]
}

/** A node to read: a Follower, or a local chain's node wrapped as one. */
export type Reader = Pick<Follower, 'read'>

/** eth_call `functionName` on a chain's local copy as `from`; a revert throws its reason. */
export async function call<A>(f: Reader, from: Address, to: Address, abi: Abi, functionName: string, args: unknown[] = []): Promise<A> {
  const data = encodeFunctionData({ abi, functionName, args } as never)
  const out = await f.read((n) => n.request({ method: 'eth_call', params: [{ from, to, data }, 'latest'] })) as Hex
  return decodeFunctionResult({ abi, functionName, data: out } as never) as A
}

/**
 * Run `data` against a chain's copy as `from` (no `to`: a creation), so a revert's reason is thrown before anything is sent:
 * Error(string)'s reason, or one of `abi`'s errors as `Name(arg, …)`.
 */
export async function simulate(f: Reader, from: Address, to: Address | undefined, data: Hex, abi?: Abi): Promise<void> {
  try {
    await f.read((n) => n.request({ method: 'eth_call', params: [{ from, to, data }, 'latest'] }))
  } catch (e) {
    // the node's RpcError carries the revert data
    const revert = (e as { data?: unknown }).data
    let reason: unknown
    try {
      if (typeof revert === 'string' && revert.length > 2) {
        const r = decodeErrorResult({ abi, data: revert as Hex })
        reason = r.errorName === 'Error' ? r.args?.[0] : abi?.some((x) => x.type === 'error' && x.name === r.errorName) ? `${r.errorName}(${(r.args ?? []).join(', ')})` : undefined
      }
    } catch {}
    throw typeof reason === 'string' ? new Error(reason, { cause: e }) : e
  }
}

/** In Onboarding's issuers list and a writer on root (issuing is a root tx the worker takes only from root's writers). */
export async function isIssuerOn(f: Follower, onboarding: Address, access: Address, me: Address): Promise<boolean> {
  const issuers = await call<Address>(f, me, onboarding, Onboarding.abi as Abi, 'issuers')
  return (await call<boolean>(f, me, issuers, AllowList.abi as Abi, 'allows', [me, '0x00000000000000000000000000000000', zeroAddress]))
    && call<boolean>(f, me, access, ChainAccess.abi as Abi, 'canWrite', [me])
}

type Code = { hash: Hex; label: string; issuer: Address; issuedAt: bigint; expiresAt: bigint; uses: number; usesLeft: number; revoked: boolean }
type Grant = { by: Address; chainId: string; at: bigint }

/** Every code, newest first; status by precedence revoked > used > expired > active. */
export async function readCodes(f: Follower, onboarding: Address, me: Address, now = Date.now() / 1000): Promise<CodeView[]> {
  const codes = await call<Code[]>(f, me, onboarding, Onboarding.abi as Abi, 'codes')
  return Promise.all(codes.toReversed().map(async (c) => {
    const grants = await call<Grant[]>(f, me, onboarding, Onboarding.abi as Abi, 'grants', [c.hash])
    const expiresAt = Number(c.expiresAt)
    return {
      hash: c.hash, label: c.label, issuer: c.issuer, issuedAt: Number(c.issuedAt), expiresAt, uses: c.uses, usesLeft: c.usesLeft,
      status: c.revoked ? 'revoked' : c.usesLeft === 0 ? 'used' : now > expiresAt ? 'expired' : 'active',
      grants: grants.map((g) => ({ by: g.by, chainId: g.chainId, at: Number(g.at) })),
    }
  }))
}
