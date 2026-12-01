// Deploy a browser chain to the worker with a deploy code (spec: 2026-11-23-deploy-to-cf-design, "Deploying a chain";
// 2026-12-01-deploy-keeps-the-chain-design: the chain keeps its own ChainAccess and Aliases; the code is redeemed on root's Onboarding).
import { decodeFunctionResult, encodeFunctionData, getAddress, keccak256, numberToHex, type Address, type Hex, type LocalAccount } from 'viem'
import { Onboarding } from '@evmb/contracts'
import { MAX_CREATE_BYTES, NodeClient, NodeError, prepareChain, type CodeRecord, type CreateChainResult } from '@evmb/node/src/client'
import { redeemTx } from '@evmb/node/src/onboarding'
import type { ChainHandle, ChainInfo, Deployed } from '../chain/handle'
import type { createChainRegistry } from '../chain/registry'

export type DeployStep = 'prepare' | 'code' | 'node' | 'replace'
export const MISMATCH = "the deployed chain differs from your browser's"

/** The deployed chain's URL (a stored nodeUrl is validated on Open, but never let a bad one break a page). */
export function deployedUrl(d: Pick<Deployed, 'nodeUrl' | 'chainId'>): string {
  try { return new URL(`/chains/${d.chainId}`, d.nodeUrl).href } catch { return `${d.nodeUrl}/chains/${d.chainId}` }
}

/** Why this chain can't be deployed, if it can't. */
export const cannotDeploy = (info: ChainInfo): string | undefined =>
  info.follows ? `Already follows ${info.follows.chainId}`
    : info.deployed ? `Already deployed as ${info.deployed.chainId}`
    : info.ephemeral ? "Benchmark chains aren't saved, so they can't be deployed"
    : info.type !== 'plain' ? 'Only plain chains can be deployed for now' : undefined

/** An error tagged with the step it failed at (`chainId`, `url`: the cloud chain exists). */
const at = <E extends Error>(e: E, step: DeployStep, extra: { chainId?: string; url?: string } = {}) => Object.assign(e, { step }, extra)
const msg = (e: unknown) => (e instanceof NodeError ? e.error : e instanceof Error ? e.message : String(e))

/** A code as Onboarding stores it (4–16 of A–Z 0–9): "205 117" and "abcd-efgh" are typed forms of "205117" and "ABCDEFGH". */
export const normalizeCode = (s: string) => s.replace(/[\s-]/g, '').toUpperCase()
/** A fresh 6-digit code, as the app issues. */
// ponytail: modulo bias of 2^32 % 10^6 is ~2^-12 per draw; fine for a rate-limited code
export const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0')

/** Root's Onboarding codes and who redeemed each for which chain (read through /call; root's members only). */
export async function rootCodes(client: NodeClient, onboarding: Address): Promise<CodeRecord[]> {
  const read = async <T>(functionName: 'codes' | 'grants', args: unknown[] = []) =>
    decodeFunctionResult({ abi: Onboarding.abi, functionName, data: await client.call('root', onboarding, encodeFunctionData({ abi: Onboarding.abi, functionName, args } as never)) } as never) as T
  const codes = await read<{ hash: Hex; expiresAt: bigint; usesLeft: number; revoked: boolean }[]>('codes')
  return Promise.all(codes.map(async (c) => ({
    hash: c.hash, expiry: c.revoked ? 0 : Number(c.expiresAt), usesLeft: c.usesLeft,
    redeemed: (await read<{ by: Address; chainId: string; at: bigint }[]>('grants', [c.hash])).map((g) => ({ by: g.by, chainId: g.chainId, at: Number(g.at) })),
  })))
}

/**
 * Install ChainAccess and Aliases into a copy of the chain, signed by `account` (its admin), redeem `code` on root's
 * Onboarding for a new chain id and upload that copy, which keeps them; on success the local chain is replaced by the
 * deployed one, its head hash checked, then converted to a follower of it (same id)
 * signing as `account`. Errors carry `step` (where it failed). Before the cloud chain exists, nothing local changes.
 * After, a failed match says "Deployed as <id>…", the browser copy is put back and `deployed` is not recorded (the
 * copies differ); a failed put-back is reported too. A failed conversion says "Deployed as <id>…" too and leaves a
 * plain chain matching the cloud head with `deployed` recorded, so `convertDeployed` converts it when next opened.
 * `onStep` is called as each step starts, with its under-the-hood detail.
 */
export async function deployChain(o: {
  chain: ChainHandle; account: LocalAccount; code: string; client: NodeClient
  registry: Pick<ReturnType<typeof createChainRegistry>, 'replaceState' | 'setDeployed' | 'convertToFollower'>
  onStep(step: DeployStep, detail: string): void
}): Promise<CreateChainResult> {
  const { chain, account, client, registry, onStep } = o
  const why = cannotDeploy(chain.info)
  if (why) throw at(new Error(why), 'prepare')
  const pending = chain.approach.pending?.() ?? 0
  if (pending > 0) throw at(new Error(`Wait for ${pending} pending transactions to settle, then deploy`), 'prepare')
  const id = chain.info.id
  const dump = await chain.approach.snapshot!()
  // the dump is ASCII JSON, so length = bytes; the redeem tx (added below) is a few hundred bytes
  const tooLarge = (d: unknown) => {
    const size = JSON.stringify(d).length + 1024
    if (size > MAX_CREATE_BYTES) throw at(new Error(`Your chain is too large to deploy (${(size / 2 ** 20).toFixed(1)} MB, limit ${MAX_CREATE_BYTES / 2 ** 20} MB)`), 'prepare')
  }
  tooLarge(dump)
  // the chain keeps these: the worker serves it through its own Aliases and ChainAccess, with `account` as admin
  let prepared: Awaited<ReturnType<typeof prepareChain>>
  try { prepared = await prepareChain(account, dump) } catch (e) { throw at(e as Error, 'prepare') }
  tooLarge(prepared) // their block adds ~75 KB
  onStep('prepare', `ChainAccess ${prepared.access} and Aliases ${prepared.aliases}, admin ${account.address}`)

  const chainId = crypto.randomUUID()
  let redeem: Hex
  try {
    const root = (await client.health()).root
    if (!root) throw new Error(`${client.baseUrl} has no root chain yet`)
    if (!root.onboarding) throw new Error(`${client.baseUrl} has no onboarding on its root chain`)
    redeem = await redeemTx(account, await client.nonce('root'), root.onboarding, normalizeCode(o.code), chainId)
  } catch (e) { throw at(e as Error, 'code') }
  onStep('code', `redeem tx ${keccak256(redeem)} for chain ${chainId} on root's Onboarding at ${client.baseUrl}`)
  onStep('node', `POST ${new URL('/chains', client.baseUrl).href}`)
  let r: CreateChainResult
  try {
    r = await client.createChain({ dump: prepared.dump, aliases: prepared.aliases, chainId, redeem })
  } catch (e) {
    // one request redeems the code (403 refused, 429 too many failures) and then starts the node (anything else)
    throw at(e as Error, e instanceof NodeError && (e.status === 403 || e.status === 429) ? 'code' : 'node')
  }

  onStep('replace', `chain ${r.chainId} at ${r.url}, head #${r.head.number} ${r.head.hash}`)
  try {
    if (r.dump.blocks.at(-1)?.hash !== r.head.hash) throw new Error(MISMATCH)
    const h = await registry.replaceState(id, r.dump)
    const local = (await h.request('eth_getBlockByNumber', ['latest', false])) as { hash?: string } | null
    if (local?.hash !== r.head.hash) throw new Error(MISMATCH)
  } catch (e) {
    let text = `Deployed as ${r.chainId} (${r.url}), but your browser copy couldn't be matched: ${msg(e)}`
    try { await registry.replaceState(id, dump) } catch (back) { text += `; putting your browser copy back failed too: ${msg(back)}` }
    throw at(new Error(text), 'replace', { chainId: r.chainId, url: r.url })
  }
  try {
    await registry.convertToFollower(id, { nodeUrl: client.baseUrl, chainId: r.chainId, account: account.address })
  } catch (e) {
    let text = `Deployed as ${r.chainId} (${r.url}), but your browser copy couldn't be switched to follow it: ${msg(e)}`
    try {
      await registry.setDeployed(id, { nodeUrl: client.baseUrl, chainId: r.chainId, at: new Date().toISOString(), head: r.head.number })
    } catch (rec) { text += `; recording the deploy failed too: ${msg(rec)}` }
    throw at(new Error(text), 'replace', { chainId: r.chainId, url: r.url })
  }
  return r
}

/**
 * A plain chain deployed before deploys converted (it has `deployed`): make it a follower of its cloud chain, signing
 * as the cloud chain's admin (whichever of `accounts` it is: `prefer`, the selected account, is asked first; the first
 * admin found ends the probing). Converts when the local block at `deployed.head` is the
 * cloud's (same hash), is the head, and nothing is pending — or when `force` (the user confirmed). Otherwise
 * `'diverged'`, nothing changed. Without the admin's key it refuses, nothing changed.
 */
export async function convertDeployed(id: string, o: {
  registry: Pick<ReturnType<typeof createChainRegistry>, 'open' | 'convertToFollower'>
  /** this browser's keys: the admin among them signs the follower */
  accounts: LocalAccount[]
  /** the selected account: most likely the admin */
  prefer?: string
  force?: boolean
}): Promise<'converted' | 'diverged'> {
  const h = await o.registry.open(id)
  const d = h.info.deployed
  if (!d || h.info.type !== 'plain') throw new Error(`chain ${id} isn't a deployed plain chain`)
  const n = Number(BigInt((await h.request('eth_blockNumber', [])) as string))
  if (!o.force && (n !== d.head || (h.approach.pending?.() ?? 0) > 0)) return 'diverged'
  let admin: LocalAccount | undefined, known: Address | undefined
  const first = (a: LocalAccount) => (a.address.toLowerCase() === o.prefer?.toLowerCase() ? 0 : 1)
  for (const a of [...o.accounts].sort((x, y) => first(x) - first(y))) {
    try {
      known = (await new NodeClient(d.nodeUrl, a).info(d.chainId)).admin
      if (known.toLowerCase() === a.address.toLowerCase()) { admin = a; break }
    } catch (e) { if (!(e instanceof NodeError && e.status === 403)) throw e } // not a member: try the next key
  }
  if (!admin) throw new Error(`Needs the chain admin's key${known ? ` (${known})` : ''}`)
  if (!o.force) {
    const cloud = (await new NodeClient(d.nodeUrl, admin).blocks(d.chainId, d.head - 1)).blocks[0]
    const local = (await h.request('eth_getBlockByNumber', [numberToHex(d.head), false])) as { hash?: string } | null
    if (!cloud || cloud.header.hash !== local?.hash) return 'diverged'
  }
  await o.registry.convertToFollower(id, { nodeUrl: d.nodeUrl, chainId: d.chainId, account: getAddress(admin.address) })
  return 'converted'
}
