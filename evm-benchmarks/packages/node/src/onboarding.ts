// Root's Onboarding: tx builders for its codes, and root's one-time identity set-up (me, profile, sessions, Onboarding).
import { bytesToHex, decodeFunctionResult, encodeDeployData, encodeFunctionData, getContractAddress, hexToBytes, zeroAddress, type Address, type Hex, type LocalAccount } from 'viem'
import { Aliases, ChainAccess, KeyGroup, Onboarding, Profile, Session, type Contract } from '@evmb/contracts'
import { codeHash, mined, type CodeRecord, type NodeClient } from './client'

/** A chain id the redeem form accepts: a lowercase UUID. */
export const CHAIN_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const ROOT_CHAIN_ID = 31337
const tx = { type: 'eip1559', chainId: ROOT_CHAIN_ID, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n } as const
// gas is free on root; a fixed limit, as claimTx's helper, so the app needn't estimate
const call = (account: LocalAccount, nonce: number, to: Address, data: Hex) => account.signTransaction({ ...tx, nonce, to, data, gas: 500_000n })
const onbCall = (account: LocalAccount, nonce: number, onboarding: Address, functionName: string, args: unknown[]) =>
  call(account, nonce, onboarding, encodeFunctionData({ abi: Onboarding.abi, functionName, args } as never))

/** A code as Onboarding stores it (4–16 of A–Z 0–9): apps drop spaces and `-` and upper-case what was typed. */
export const normalizeCode = (s: string) => s.replace(/[\s-]/g, '').toUpperCase()
export const isValidCode = (s: string) => /^[A-Z0-9]{4,16}$/.test(normalizeCode(s))
/** A fresh 6-digit Onboarding code (client.ts `generateCode` is the 4-word ChainAccess invite code). */
export function generateOnboardingCode(): string {
  // ponytail: modulo bias of 2^32 % 10^6 is ~2^-12 per draw; fine for a rate-limited code
  return String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0')
}

export type OnboardingCode = CodeRecord & { revoked: boolean }
/** Root's Onboarding codes and who redeemed each for which chain, read through `POST /chains/root/call` (root's readers only). */
export async function rootCodes(client: NodeClient, onboarding: Address): Promise<OnboardingCode[]> {
  const read = async <T>(functionName: 'codes' | 'grants', args: unknown[] = []) =>
    decodeFunctionResult({ abi: Onboarding.abi, functionName, data: await client.call('root', onboarding, encodeFunctionData({ abi: Onboarding.abi, functionName, args } as never)) } as never) as T
  const codes = await read<{ hash: Hex; expiresAt: bigint; usesLeft: number; revoked: boolean }[]>('codes')
  return Promise.all(codes.map(async (c) => ({
    hash: c.hash, expiry: Number(c.expiresAt), usesLeft: c.usesLeft, revoked: c.revoked,
    redeemed: (await read<{ by: Address; chainId: string; at: bigint }[]>('grants', [c.hash])).map((g) => ({ by: g.by, chainId: g.chainId, at: Number(g.at) })),
  })))
}

export const issueTx = (account: LocalAccount, nonce: number, onboarding: Address, code: string, label: string, expiresAt: number, uses: number) =>
  onbCall(account, nonce, onboarding, 'issue', [codeHash(code), label, BigInt(expiresAt), uses])

export const revokeTx = (account: LocalAccount, nonce: number, onboarding: Address, hash: Hex) =>
  onbCall(account, nonce, onboarding, 'revoke', [hash])

export const redeemTx = (account: LocalAccount, nonce: number, onboarding: Address, code: string, chainId: string) =>
  onbCall(account, nonce, onboarding, 'redeem', [code, chainId])

const sha256 = async (bytecode: Hex) => bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', hexToBytes(bytecode)))).slice(2)
/** As packages/workspace/src/recipes.ts formatRecipe({ kind: 'builtin', id, sha256 }), which node can't import. */
const builtin = async (id: string, c: Contract) => `builtin:${id};sha256=${await sha256(c.bytecode)}`

/**
 * Root's identity, decided from GET /health alone (so a root key rotated out of `me` still runs it): when root has no
 * "onboarding", deploy `me` (KeyGroup of `rootKey`, reporting to root's Aliases), its Profile and Session, and Onboarding(me); register them in root's
 * Aliases; turn on sessions; make `me` ChainAccess's admin. One submit. Otherwise send nothing.
 */
export async function ensureRootIdentity(client: NodeClient, rootKey: LocalAccount): Promise<{ admin: Address; onboarding: Address }> {
  const root = (await client.health()).root
  if (!root) throw new Error('no root chain yet')
  if (root.onboarding) return { admin: root.admin as Address, onboarding: root.onboarding }
  // ponytail: on a root whose ChainAccess predates isAdmin (no onboarding yet), setAdmin(me) would lock the root key out; bootstrap can't reach that state today
  const [nonce, { aliases }] = [await client.nonce('root'), await client.info('root')]
  const at = (k: number) => getContractAddress({ from: rootKey.address, nonce: BigInt(nonce + k) })
  const [me, profile, sessions, onboarding] = [at(0), at(1), at(2), at(3)]
  const deploy = (c: Contract, args: unknown[], k: number) => rootKey.signTransaction({ ...tx, nonce: nonce + k, data: encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args } as never), gas: 5_000_000n })
  const fn = (to: Address, abi: Contract['abi'], functionName: string, args: unknown[], k: number) => call(rootKey, nonce + k, to, encodeFunctionData({ abi, functionName, args } as never))
  const salt = () => bytesToHex(crypto.getRandomValues(new Uint8Array(32)))
  const meArgs = [rootKey.address, salt(), aliases]
  const sessionArgs = [profile, salt()]
  const onbArgs = [me, salt()]
  const register = async (name: string, target: Address, id: string, c: Contract, args: unknown[], k: number) =>
    fn(aliases, Aliases.abi, 'register', [name, target, await builtin(id, c), JSON.stringify(args), zeroAddress], k)
  mined(await client.submit('root', [
    await deploy(KeyGroup, meArgs, 0),
    await deploy(Profile, [me], 1),
    await deploy(Session, sessionArgs, 2),
    await deploy(Onboarding, onbArgs, 3),
    await register('me', me, 'key-group', KeyGroup, meArgs, 4),
    await register('profile', profile, 'profile', Profile, [me], 5),
    await register('sessions', sessions, 'sessions', Session, sessionArgs, 6),
    await fn(root.access as Address, ChainAccess.abi, 'setSessions', [sessions], 7),
    await register('onboarding', onboarding, 'onboarding', Onboarding, onbArgs, 8),
    await fn(root.access as Address, ChainAccess.abi, 'setAdmin', [me], 9),
  ]))
  // mined() throws on a reverted tx; this also catches an admin or alias that ended up elsewhere
  const now = (await client.health()).root
  if (now?.admin.toLowerCase() !== me.toLowerCase() || now.onboarding !== onboarding)
    throw new Error(`root identity set-up failed: root's admin is ${now?.admin} and onboarding ${now?.onboarding}, not the deployed ${me} and ${onboarding}`)
  return { admin: me, onboarding }
}
