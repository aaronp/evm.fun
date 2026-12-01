// The app layer, UI-free: this device's chains (local webevm chains kept as dumps), deploying one with an
// onboarding code (or vouched for), retrying an unfinished deploy, following a deployed one, and root's codes.
import { toAccount } from 'viem/accounts'
import { encodeDeployData, encodeFunctionData, getContractAddress, hexToBytes, keccak256, parseEventLogs, toFunctionSelector, parseTransaction, toHex, zeroAddress, type Abi, type Address, type Hex, type Log, type LocalAccount } from 'viem'
import { createNode, type SerializedState, type SlimNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import type { KeyVault } from '@evmb/keys'
import { WalletError, type Grant, type GrantRequest, type Payload, type Scope, type Wallet, type Wallets } from '@mychain/signer'
import { Aliases, ChainAccess, HttpApi, KeyEntries, KeyGroup, MintableToken, Onboarding, Policy, Profile, Session } from '@evmb/contracts'
import { CHAIN_ID_RE, Follower, absent, FollowerGone, FollowerRemoved, noSuchChain, NodeClient, NodeError, accessTx, callAs, codeHash, liveSync, mined, parseMapping, redeemTx, serveApi, setupLayout, setupTxs, siteHash, type FollowerStore, type LiveState, type NodeConfig } from '@evmb/node'
import { VALID_FOR, VOUCH_SECONDS, generateCode, isValidCode, normalizeCode } from './codes'
import { call, isIssuerOn, readCodes, simulate, type CodeView, type Reader } from './onboarding'
import { SELF_ID, checkDeleteContact, keyAddress, parseKeyList, type Contact, type Group } from './contacts'
import { formatRecipe, parseRecipe, sha256Hex, validName } from './recipes'
import type { ChainRecord, Draft, WorkspaceStorage } from './storage'
import { actionFor, checkSignature, pendingAction, type ActionMessage, type PendingAction } from './actions'

/** A read on a cloud chain while "You" is locked: reads never unlock; sign in (or start an action) first. */
export class SignInNeeded extends Error {
  override name = 'SignInNeeded'
  constructor() { super('Sign in to read.') }
}

export type CodeSource = { code: string } | { vouch: true }
type RootInfo = { onboarding: Address; access: Address }
export type Role = 'admin' | 'writer' | 'reader'
/** Chain admin as its ChainAccess says: whether I am one, its `admin()`, and that admin's Aliases name (a KeyGroup) if listed. */
export type AdminView = { ok: boolean; admin: Address; group?: string }
export type AccessView = { admin: Address; members: { address: Address; role: Role }[]; me: Role }
export type GrantResult = { granted: Address[]; skipped: Address[]; failed: { address: Address; reason: string }[] }
/** An installed contract's display metadata, from its Aliases `meta` (JSON; unknown keys are kept as stored). */
export type Meta = { label?: string; icon?: string; position?: number; color?: string; style?: 'tinted' | 'solid' | 'outline'; nav?: boolean }
export type ContractView = { name: string; address: Address; recipe: string; params: string; access: Address; meta: Meta }
/** A contract to install: `args` are its constructor's; `recipe` as recipes.ts formats it; `params` what Aliases records (default: `args` as JSON). */
export type Install = { name: string; abi: Abi; bytecode: Hex; args: unknown[]; recipe: string; params?: string }
export type ApiView = { target: Address; routes: string; admin: Address; editors: Address[]; callers: Address[] }
type Alias = { name: string; target: Address; recipe: string; params: string; access: Address }
export type EventView = { name: string; args: Record<string, unknown>; block: number; tx: Hex }
/**
 * A key group's key joined with its `keys` entry; `walletId` (and `signingUrl`, the same) is the wallet that holds it ('' = this
 * app's default wallet). With no entry: `registered` false, named `unregistered`, the rest empty.
 */
export type KeyView = { key: Address; algorithm: string; name: string; signingUrl: string; walletId: string; addedAt: number; registered: boolean }
/** `meta`: its Aliases display metadata (from `keyGroups`) */
export type KeyGroupView = { name: string; address: Address; keys: KeyView[]; meta?: Meta }
/** One policy rule whose key set is the one asked about: `alias` is the target's Aliases name (`all contracts` for the chain-wide target), `label` the action. */
export type ControlView = { target: Address; alias?: string; action: Hex; label: string }
/** Where a key is used on one of my chains (`chain` its id, `name` its name): its Key entry, if any, and the listed key groups holding it. */
/** `groups`: by alias (`name`) with its display `label` when it has one */
export type KeyUse = { chain: string; name: string; entry?: { name: string; walletId: string }; groups: { name: string; label?: string; address: Address }[] }
/** A `keys` entry; `groups`: the names of the listed key groups holding its key. */
export type KeyEntryView = { key: Address; publicKey: Hex | ''; algorithm: string; name: string; walletId: string; addedAt: number; groups: string[] }
/** Why identity can't be set up on a chain whose ChainAccess predates sessions. */
export const OLD_CHAIN = 'This chain was created before sessions; create a new chain to use identity.'
/** Why a chain's key groups can't be read: one has the KeyGroup from before Key Entries (pre plan 38). */
export const PREDATES = 'This chain predates key entries; create a new one.'
/** Deploy of a local chain with no ChainAccess/Aliases yet (an install adds them). */
export const INSTALL_FIRST = 'Install a contract on this chain first, then deploy.'
/** A chain's identity: its `me` KeyGroup, Profile and Session; `on` when ChainAccess points at that Session. */
export type IdentityView = { keyGroup: Address; profile: Address; sessions: Address; on: boolean; keys: KeyView[] }
export type SessionView = { key: Address; siteHash: Hex; expiry: number; chainWrite: boolean; grants: { target: Address; name?: string; read: boolean; write: boolean }[]; approvedBy: Address; approvedAt: number; revoked: boolean }
export type SessionGrant = { target: Address; read: boolean; write: boolean }
type Call = { to: Address; abi: Abi; fn: string; args: unknown[] }
type Options = {
  workerUrl: string; keys: KeyVault; me: Address; storage: WorkspaceStorage; wasm: NodeConfig['wasm']
  /** where followers keep their copies (keyed by chain id); none: each follower boots from the cloud */
  followerStore?: FollowerStore
  /** who signs identity actions and codes, by wallet id (`keys` signs as `me` only: the txs that carry them, and their role calls) */
  wallets: Wallets
  /** the wallet of a key whose wallet id is empty, and of an action not told which to sign with */
  defaultWallet: string
}

const CHAIN_ID = 31337
/** the prototype's contact colours, cycled for new contacts and groups */
const PALETTE = ['#3B5BDB', '#107569', '#6941C6', '#B54708', '#C11574', '#175CD3', '#344054']
const SESSION_DAYS = 30
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** Why granting `a` `role` would change nothing on a chain with access `v` (already the admin / a writer / a reader), else undefined. */
const hasRole = (v: AccessView, a: Address, role: 'read' | 'write') => {
  if (same(a, v.admin)) return 'already the admin'
  const was = v.members.find((m) => same(m.address, a))?.role
  if (was === 'admin') return 'already an admin'
  if (was === 'writer') return 'already a writer'
  if (was === 'reader' && role === 'read') return 'already a reader'
}
/** A pasted address: trimmed, `0x` + 40 hex digits in any case; lowercased (no checksum to fail). */
const address = (raw: string): Address => {
  const a = raw.trim()
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw new Error('bad address')
  return a.toLowerCase() as Address
}
/** A cloud read whose refusal reads as the workspace's: 403 → `no access to this chain`, 404 → `no such chain`. */
const cloud = <A>(p: Promise<A>): Promise<A> => p.catch((e) => {
  if (e instanceof NodeError && (e.status === 403 || e.status === 404)) throw new Error(e.status === 403 ? 'no access to this chain' : 'no such chain', { cause: e })
  throw e
})
/** `cloud`'s refusal: 403 or 404 from the worker. */
const noAccess = (e: unknown) => e instanceof Error && e.cause instanceof NodeError && (e.cause.status === 403 || e.cause.status === 404)
/** A local node read as a Follower is. */
const reader = (n: SlimNode): Reader => ({ read: (fn) => fn(n) })
const NOT_ALLOWED = 'not allowed to create this chain'
/** Chain `id` read through the worker's POST call as the client's signer; a revert as its reason (as a local eth_call's). */
const remote = (client: NodeClient, id: string): Reader => ({
  read: (fn) => fn({
    request: ({ params }: { params: [{ to: Address; data: Hex }] }) => cloud(client.call(id, params[0].to, params[0].data)
      .catch((e) => { throw e instanceof NodeError && e.status === 422 ? new Error(e.error) : e })),
  } as unknown as SlimNode),
})
const message = (e: unknown) => (e instanceof NodeError ? e.error : e instanceof Error ? e.message : String(e))

/** Whether scopes `a` and `b` are the same: `functions` as a set, none matching only none (no wider grants). */
const sameScope = (a: Scope, b: Scope) => {
  const lc = (x?: string) => x?.toLowerCase(), fns = (s: Scope) => s.functions && [...new Set(s.functions.map(lc))].sort().join()
  return a.chain === b.chain && a.chainId === b.chainId && same(a.contract, b.contract) && lc(a.salt) === lc(b.salt) && lc(a.session) === lc(b.session) && fns(a) === fns(b)
}
const encode = (c: Call) => encodeFunctionData({ abi: c.abi, functionName: c.fn, args: c.args } as never)
const deployData = (c: Install) => encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args: c.args } as never)
const register = (a: Alias) => encodeFunctionData({ abi: Aliases.abi, functionName: 'register', args: [a.name, a.target, a.recipe, a.params, a.access] })
const registerData = (c: Install, target: Address, params: string) => register({ name: c.name, target, recipe: c.recipe, params, access: zeroAddress })
/** A register's gas: stored params cost ~22k per 32 bytes (an HTTP API's hold its whole mapping), so 1k per byte on top. */
const registerGas = (params: string) => 1_000_000n + 1_000n * BigInt(new TextEncoder().encode(params).length)
const TX = { type: 'eip1559', chainId: CHAIN_ID, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n } as const
/** `c`'s creation at `nonce` and its register in `aliases` at `nonce + 1` (`target`: where the creation lands). */
const installTxs = (a: LocalAccount, nonce: number, c: Install, aliases: Address, target: Address, params: string) => Promise.all([
  a.signTransaction({ ...TX, nonce, data: deployData(c), gas: 10_000_000n }),
  a.signTransaction({ ...TX, nonce: nonce + 1, to: aliases, data: registerData(c, target, params), gas: registerGas(params) }),
])
const nonceOf = async (n: SlimNode, a: Address) => Number(BigInt(await n.request({ method: 'eth_getTransactionCount', params: [a, 'latest'] }) as string))
const succeeded = async (n: SlimNode, t: Hex) => Number((await n.request({ method: 'eth_getTransactionReceipt', params: [keccak256(t)] }) as { status: string }).status) === 1
const names = (f: Reader, me: Address, aliases: Address) => call<Alias[]>(f, me, aliases, Aliases.abi as Abi, 'all')
/** The Aliases at `aliases`'s meta strings in `all()` order; null on one without `metas()` (before plan 42). */
const metasOf = (f: Reader, me: Address, aliases: Address) =>
  call<string[]>(f, me, aliases, Aliases.abi as Abi, 'metas').catch((e) => { if (absent(e)) return null; throw e })
/** A stored meta: its JSON object, known keys of the wrong type dropped; anything else (invalid JSON, none) `{}`. */
const parseMeta = (s: string): Meta => {
  let m: Record<string, unknown>
  try { m = JSON.parse(s) } catch { return {} }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return {}
  for (const [k, t] of [['label', 'string'], ['icon', 'string'], ['position', 'number'], ['color', 'string'], ['style', 'string'], ['nav', 'boolean']] as const) if (k in m && typeof m[k] !== t) delete m[k]
  return m as Meta
}
/** The contracts listed in the Aliases at `aliases`, each with its meta (`{}` on an Aliases without `metas()`). */
const listed = async (f: Reader, me: Address, aliases: Address): Promise<ContractView[]> => {
  const [as, ms] = await Promise.all([names(f, me, aliases), metasOf(f, me, aliases)])
  return as.map(({ name, target, recipe, params, access }, i) => ({ name, address: target, recipe, params, access, meta: parseMeta(ms?.[i] ?? '') }))
}
/** `cs` in display order: lower `meta.position` first, then those without one, each tie in Aliases order. */
export const byPosition = (cs: ContractView[]) =>
  [...cs].sort((a, b) => (a.meta.position ?? Infinity) - (b.meta.position ?? Infinity) || 0)
/** The pre-38 KeyGroup's `keys()` (each key with its metadata), enough to tell one apart: the current `keys()` doesn't decode as it. */
const OLD_KEYS = [{ type: 'function', name: 'keys', stateMutability: 'view', inputs: [], outputs: [{ type: 'tuple[]', components: [{ name: 'key', type: 'address' }, { name: 'algorithm', type: 'string' }] }] }] as const satisfies Abi
const isOld = (f: Reader, me: Address, group: Address) => call(f, me, group, OLD_KEYS, 'keys').then(() => true, () => false)
type Entry = { key: Address; publicKey: Hex; algorithm: string; name: string; walletId: string; addedAt: bigint }
/** The KeyGroup at `group`'s keys, read as `me`, joined with the Key Entries at `entries` (none: every key unregistered); `PREDATES` on a pre-38 group. */
const keysOf = async (f: Reader, me: Address, group: Address, entries?: Address): Promise<KeyView[]> => {
  if (await isOld(f, me, group)) throw new Error(PREDATES)
  const ks = await call<{ key: Address; addedAt: bigint }[]>(f, me, group, KeyGroup.abi, 'keys')
  const es = entries ? await call<Entry[]>(f, me, entries, KeyEntries.abi, 'entries') : []
  return ks.map(({ key, addedAt }) => {
    const e = es.find((x) => same(x.key, key))
    return { key, algorithm: e?.algorithm ?? '', name: e?.name ?? 'unregistered', signingUrl: e?.walletId ?? '', walletId: e?.walletId ?? '', addedAt: Number(addedAt), registered: !!e }
  })
}
/**
 * ChainAccess `at`'s admin and members as the worker's GET /nodes lists them (admins, writers, readers; `access` keeps each
 * address's first, highest, role), without the presence only the worker knows.
 */
const membersOf = async (f: Reader, me: Address, at: Address) => {
  const get = <A>(fn: string) => call<A>(f, me, at, ChainAccess.abi, fn)
  const [admin, writers, readers] = await Promise.all([get<Address>('admin'), get<Address[]>('writers'), get<Address[]>('readers')])
  const admins = await get<Address[]>('admins').catch((e) => { if (absent(e)) return [admin]; throw e })
  const as = (role: Role) => (address: Address) => ({ address, role })
  return { admin, members: [...admins.map(as('admin')), ...writers.map(as('writer')), ...readers.map(as('reader'))] }
}
const isKeyGroup = (c: ContractView) => parseRecipe(c.recipe)?.id === 'key-group'
/** The contract named `name` of built-in recipe `recipe` in `cs`, if any (another recipe under that name isn't it). */
const named = (cs: ContractView[], name: string, recipe: string) => cs.find((c) => c.name === name && parseRecipe(c.recipe)?.id === recipe)?.address
/** The chain's Key Entries (Aliases `keys`, recipe `key-entries`), if any. */
const entriesOf = (cs: ContractView[]) => named(cs, 'keys', 'key-entries')
/** Aliases uninstall (and removeKeyGroup) won't unlist: Aliases itself, `me`, the bootstrap's governing group, and the chain's single contracts (policy, keys, profile, sessions). */
export const KEPT = ['aliases', 'me', 'admins', 'policy', 'keys', 'profile', 'sessions']
const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
/** Built-in contract `k` to install as `name`, its recipe `builtin:<id>`. */
const builtin = async (name: string, k: { abi: Abi; bytecode: Hex }, id: string, args: unknown[]): Promise<Install> =>
  ({ name, abi: k.abi, bytecode: k.bytecode, args, recipe: formatRecipe({ kind: 'builtin', id, sha256: await sha256Hex(hexToBytes(k.bytecode)) }) })
/** Policy's READ action: `bytes4(keccak256("mychain.read"))`. */
const READ = keccak256(toHex('mychain.read')).slice(0, 10) as Hex
/** The ABIs of the built-in recipes that have function rules worth naming. */
const BUILTIN_ABIS: Record<string, Abi> = { aliases: Aliases.abi as Abi, 'key-group': KeyGroup.abi, policy: Policy.abi, 'key-entries': KeyEntries.abi, profile: Profile.abi, sessions: Session.abi, token: MintableToken.abi, onboarding: Onboarding.abi, 'http-api': HttpApi.abi }
/** Policy's WRITE action: `bytes4(keccak256("mychain.write"))`. */
const WRITE = keccak256(toHex('mychain.write')).slice(0, 10) as Hex
/** The bootstrap's rule: chain WRITE → `admins`. */
const ruleCall = (policy: Address, admins: Address): Call => ({ to: policy, abi: Policy.abi, fn: 'setRule', args: [zeroAddress, WRITE, admins] })
/** `key`'s entry in the Key Entries at `entries` (`publicKey` `0x` when unknown). */
const entryCall = (entries: Address, key: Address, publicKey: Hex, name: string, walletId: string): Call =>
  ({ to: entries, abi: KeyEntries.abi, fn: 'register', args: [key, publicKey, 'secp256k1', name, walletId] })
/** The public key in a pasted key (an address or 0x04 public key), else `0x`. */
const publicKeyIn = (raw: string): Hex => (/^0x04/i.test(raw.trim()) ? raw.trim() : '0x') as Hex
/** `p`'s `act` call with `sig`; KeyGroup's ABI for any SignedActions' act (a Session's, Key Entries'): the selector and encoding are the same. */
const actData = (p: PendingAction, sig: Hex) => encodeFunctionData({ abi: KeyGroup.abi, functionName: 'act', args: [p.typedData.message as ActionMessage, sig] } as never)
const selector = (x: Call) => encode(x).slice(0, 10) as Hex
/** Why `data` from `from` reverts on `f` now (re-run as an eth_call): its reason, else `tx reverted`. */
const why = (f: Reader, from: Address, to: Address | undefined, data: Hex) => simulate(f, from, to, data).then(() => 'tx reverted', message)

/** A local chain's node (as packages/node/scripts/bootstrap.ts freshDump), from `dump` or a fresh genesis; disposed after `fn`. */
async function withNode<A>(wasm: NodeConfig['wasm'], dump: SerializedState | undefined, fn: (n: SlimNode) => Promise<A>) {
  const node = await createNode({
    chainId: CHAIN_ID, computeStateRoot: true, miningConfig: { type: 'manual' }, blockEnv: { baseFeePerGas: 0n },
    genesisTimestamp: BigInt(Math.floor(Date.now() / 1000)), engine: await createRevmEngine({ wasm }),
  })
  try {
    if (dump) await node.loadState(dump)
    return await fn(node)
  } finally { await node.dispose() }
}

export class Workspace {
  private records: Map<string, ChainRecord>
  private listeners = new Set<() => void>()
  private deploying = new Set<string>()
  /** root's local copy, opened on first use and synced before each read */
  private rootF?: Promise<Follower>
  /** reads of root's copy one at a time (sync then fn) */
  private rootReads: Promise<unknown> = Promise.resolve()
  /** txs on one chain one at a time, by chain id (root's: issue, revoke, a create's redeem): each reads my nonce then sends */
  private queues = new Map<string, Promise<unknown>>()
  /** identity-action grants, by wallet, then `<chain id>|<contract, lowercase>` */
  private grants = new WeakMap<Wallet, Map<string, Grant>>()

  private constructor(private o: Options, records: ChainRecord[]) {
    // a deployed record's leftover copy-names failure (before plan 47) and its local Aliases mean nothing now
    const clean = ({ error: _, aliases: _a, ...c }: ChainRecord) => c
    this.records = new Map(records.map((c) => [c.id, c.status === 'deployed' && c.error?.startsWith('names not copied') ? clean(c) : c]))
  }

  static async open(o: Options): Promise<Workspace> {
    return new Workspace(o, await o.storage.load())
  }

  /** My list: every record but another key's shared ones. */
  chains(): ChainRecord[] { return [...this.records.values()].filter((c) => !this.othersShared(c)) }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /**
   * A new local chain, bootstrapped in its first block, all sent by "You": ChainAccess and Aliases (listing itself), then `admins` (`gov.key`
   * only), `policy`, `keys`, the rule chain WRITE → admins, ChainAccess's admin set to `admins`, and `gov.key`'s entry (name
   * `gov.name`, wallet `gov.wallet`) as an Action that key signs: from the key store when This browser holds it (no popup),
   * else through a grant from `gov.wallet`. No `gov`: "You" through the default wallet, named that wallet's label.
   * Saved only when all of it lands (a cancelled unlock or wallet approval, or a revert, saves nothing).
   */
  async createChain(name: string, desc: string, gov?: { wallet: string; key: Address; name: string }): Promise<ChainRecord> {
    const { keys, me, wasm, wallets, defaultWallet } = this.o
    const g = gov ?? { wallet: defaultWallet, key: me, name: this.defaultName() }
    // a chosen wallet must be set up here, even when the key store signs for it
    if (gov && !wallets.get(gov.wallet).ok) throw new Error(`No wallet "${gov.wallet}" is set up in this app.`)
    const id = crypto.randomUUID(), purpose = `Create ${name}`
    // the sender: the chosen key when This browser holds it (one unlock, its own), else "You"; it gains no power either way
    const from = same(g.key, me) || await keys.hasKey(g.key) ? g.key : me
    const at = (nonce: number) => getContractAddress({ from, nonce: BigInt(nonce) })
    const { access, aliases, next } = setupLayout(from, 0)
    const [admins, policy, entries] = [at(next), at(next + 2), at(next + 4)]
    const entriesSalt = salt()
    const bundle = [
      await builtin('admins', KeyGroup, 'key-group', [g.key, salt(), aliases]),
      await builtin('policy', Policy, 'policy', [from, salt()]),
      await builtin('keys', KeyEntries, 'key-entries', [policy, entriesSalt]),
    ]
    // `keys` doesn't exist yet: its domain is the one it will have
    const entry = (publicKey: Hex) => actionFor({ name: 'mychain', version: '1', chainId: CHAIN_ID, verifyingContract: entries, salt: entriesSalt }, id, g.key, purpose, encode(entryCall(entries, g.key, publicKey, g.name, g.wallet)))
    const byVault = async (a: LocalAccount) => { const p = entry(a.publicKey ?? '0x'); return actData(p, await a.signTypedData(p.typedData as never)) }
    const byWallet = async () => {
      const w = wallets.get(g.wallet)
      if (!w.ok) throw new Error(`No wallet "${g.wallet}" is set up in this app.`)
      const p = entry('0x')
      const r: GrantRequest = { chain: id, chainId: CHAIN_ID, salt: entriesSalt, contract: entries, functions: [p.typedData.message.data.slice(0, 10) as Hex], purpose, keys: [g.key] }
      // a one-off grant (the chain isn't saved yet): revoked once it has signed
      const grant = await this.walletGrant(w.wallet, r)
      const sig = await grant.signer().sign({ kind: 'typed', typedData: p.typedData } as Payload, purpose).finally(() => grant.revoke().catch(() => {}))
      if (!await checkSignature(p, sig)) throw new Error(`That signature isn’t from ${short(g.key)}.`)
      return actData(p, sig)
    }
    // a key in another wallet approves first (there), so a cancel costs nothing; a key This browser holds is the sender
    // and signs its own entry
    const theirs = same(g.key, from) ? undefined : await byWallet()
    const params = (c: Install) => JSON.stringify(c.args)
    const dump = await withNode(wasm, undefined, async (n) => {
      const txs = await (await keys.resolve(from, purpose)).withSigner(async (a) => {
        const call = (x: Call, nonce: number) => a.signTransaction({ ...TX, nonce, to: x.to, data: encode(x), gas: 10_000_000n })
        return [
          ...(await setupTxs(a, 0, CHAIN_ID)),
          ...(await Promise.all(bundle.map((c, i) => installTxs(a, next + 2 * i, c, aliases, at(next + 2 * i), params(c))))).flat(),
          await call(ruleCall(policy, admins), next + 6),
          await call({ to: access, abi: ChainAccess.abi, fn: 'setAdmin', args: [admins] }, next + 7),
          await a.signTransaction({ ...TX, nonce: next + 8, to: entries, data: theirs ?? await byVault(a), gas: 10_000_000n }),
        ]
      })
      for (const t of txs) await n.request({ method: 'eth_sendRawTransaction', params: [t] })
      await n.mine()
      const ok = await Promise.all(txs.map((t) => succeeded(n, t)))
      if (ok.includes(false)) {
        const { to, data } = parseTransaction(txs[ok.indexOf(false)]!)
        throw new Error(await why(reader(n), from, to ?? undefined, data!))
      }
      return n.dumpState()
    })
    return this.put({ id, name, desc, createdAt: Date.now(), status: 'local', by: me, aliases, dump })
  }

  /** The name of "You"'s entry: the default wallet's label (its id when it isn't set up). */
  private defaultName() {
    const w = this.o.wallets.get(this.o.defaultWallet)
    return w.ok ? w.label : this.o.defaultWallet
  }

  /** Whether chain `id` has the bootstrap (`admins`, `policy`, `keys`, the rule): `old` when a key group predates Key Entries. */
  async chainSetup(id: string): Promise<'ready' | 'missing' | 'old'> {
    const cs = await this.contracts(id)
    const [admins, policy, entries] = [named(cs, 'admins', 'key-group'), named(cs, 'policy', 'policy'), entriesOf(cs)]
    if (!cs.length) return 'missing'
    return this.onChain(await this.record(id), async (f) => {
      for (const g of cs.filter(isKeyGroup)) if (await isOld(f, this.o.me, g.address)) return 'old'
      if (!admins || !policy || !entries) return 'missing'
      return same(await call<Address>(f, this.o.me, policy, Policy.abi, 'ruleOf', [zeroAddress, WRITE]), admins) ? 'ready' : 'missing'
    })
  }

  /**
   * Bootstrap chain `id` (admin only), as createChain does, each step skipped when it's there (so an interrupted one resumes):
   * install `admins`, `policy`, `keys`; set the rule; register my key.
   */
  async setupChain(id: string): Promise<void> {
    await this.unlock('Set up this chain', id)
    await this.mayInstall(id)
    if ((await this.chainSetup(id)) === 'old') throw new Error(PREDATES)
    const { me } = this.o
    const cs = await this.contracts(id)
    const at = async (c: Install) => named(cs, c.name, parseRecipe(c.recipe)!.id) ?? (await this.install(id, c)).address
    const admins = await at(await builtin('admins', KeyGroup, 'key-group', [me, salt(), await this.indexOf(id)]))
    const policy = await at(await builtin('policy', Policy, 'policy', [me, salt()]))
    const entries = await at(await builtin('keys', KeyEntries, 'key-entries', [policy, salt()]))
    const [rule, registered] = await this.onChain(await this.record(id), (f) => Promise.all([
      call<Address>(f, me, policy, Policy.abi, 'ruleOf', [zeroAddress, WRITE]),
      call<boolean>(f, me, entries, KeyEntries.abi, 'has', [me]),
    ]))
    const unruled = BigInt(rule) === 0n
    // the rule and my registration in one submit, so an interrupted setup can't leave the chain `ready` with my key unregistered
    const publicKey = registered ? undefined : await (await this.o.keys.resolve(me, 'Register this browser')).withSigner(async (a) => a.publicKey ?? '0x')
    const txs = [...(unruled ? [ruleCall(policy, admins)] : []), ...(publicKey ? [entryCall(entries, me, publicKey, this.defaultName(), this.o.defaultWallet)] : [])]
    // the register is allowed only once the rule is set, so with the rule only the rule is simulated first
    if (txs.length) await this.calls(id, 'Set up this chain', txs, unruled ? 1 : txs.length)
  }

  /** Rename a chain: metadata on this device only (no network call). */
  async renameChain(id: string, name: string, desc: string): Promise<ChainRecord> {
    return this.put({ ...(await this.stored(id)), name, desc })
  }

  /**
   * Add a cloud chain I can read by its id (trimmed, lowercased: `root` or a UUID) as `shared`, named `name` or by default
   * `Root` / `Chain <first 8 of id>`. An id already in my list gives that record unchanged. Another key's shared record of it
   * gets me added to its `sharedBy` (its name kept).
   */
  async openShared(raw: string, name?: string): Promise<ChainRecord> {
    const id = raw.trim().toLowerCase()
    if (id !== 'root' && !CHAIN_ID_RE.test(id)) throw new Error('bad chain id')
    const had = await this.latest(id)
    if (had && !this.othersShared(had)) return had
    await this.unlock(`Open chain ${id}`)
    if (!(await this.canRead(id))) throw new Error('no access to this chain')
    // ponytail: read-then-save, so two keys adding one chain at the same instant can drop one; one key is active per tab
    const now = await this.latest(id)
    if (now) return this.put({ ...now, sharedBy: [...now.sharedBy!, this.o.me] })
    return this.put({ id, name: name || (id === 'root' ? 'Root' : `Chain ${id.slice(0, 8)}`), desc: '', createdAt: Date.now(), status: 'shared', sharedBy: [this.o.me] })
  }

  /** Remove my key from a shared chain on this browser; the record goes when no key is left (only shared ones: nothing else is deleted here). */
  async forget(id: string): Promise<void> {
    const c = await this.stored(id)
    if (c.status !== 'shared') throw new Error(`chain ${id} is ${c.status}, not shared`)
    const left = c.sharedBy!.filter((a) => !this.isMe(a))
    if (left.length) return void (await this.put({ ...c, sharedBy: left }))
    await this.o.storage.remove(id)
    this.records.delete(id)
    this.changed()
  }

  /** Whether my key can read cloud chain `id` (GET /chains/<id>): 403 → false, 404 → `no such chain`. */
  async canRead(id: string): Promise<boolean> {
    try {
      await cloud(this.client(`Open chain ${id}`).info(id))
      return true
    } catch (e) {
      if (e instanceof Error && e.message === 'no access to this chain') return false
      throw e
    }
  }

  /**
   * Redeem `src.code` for this chain on root and create it in the cloud, in one request. `{vouch: true}`: an issuer
   * issues a 1-use code for it first (`Vouch: <name>`, VOUCH_SECONDS) and deploys with that.
   */
  deploy(id: string, src: CodeSource): Promise<ChainRecord> {
    return this.once(id, async () => {
      const code = 'code' in src ? normalizeCode(src.code) : undefined
      if (code !== undefined && !isValidCode(code)) throw new Error('bad code')
      const c = await this.stored(id)
      if (c.status !== 'local') throw new Error(`chain ${id} is ${c.status}, not local`)
      // no Aliases (a bare chain from before plan 38): nothing for the worker to serve it through until an install adds them.
      // Not PREDATES: an `old` key group is only found through the Aliases, so such a chain always reads `missing`
      if (!c.aliases) throw new Error(INSTALL_FIRST)
      await this.admitted(id)
      await this.unlock(`Deploy ${c.name}`)
      const root = await this.rootInfo()
      if (code) return this.send(id, { code, onboarding: root.onboarding })
      if (!(await this.issuerOn(root))) throw new Error('Only issuers can vouch')
      return this.send(id, { code: await this.issue(root.onboarding, generateCode(), `Vouch: ${c.name}`, VOUCH_SECONDS, 1), onboarding: root.onboarding })
    })
  }

  /** Resend an unfinished deploy without the redeem (the grant may exist from the first attempt). */
  retryDeploy(id: string): Promise<ChainRecord> {
    return this.once(id, async () => {
      const c = await this.stored(id)
      if (c.status !== 'unfinished') throw new Error(`chain ${id} is ${c.status}, not unfinished`)
      // nothing installs on an unfinished chain, so one without Aliases (sent with the old set-up pair) can't be resent
      if (!c.aliases) throw new Error(PREDATES)
      // refused before any prompt: an unfinished chain's admin check reads its dump
      await this.admitted(id)
      await this.unlock(`Deploy ${c.name}`)
      return this.send(id)
    })
  }

  /** A Follower of a deployed or shared chain, signing as `me`; the caller syncs (e.g. liveSync) and disposes it. */
  async follower(id: string): Promise<Follower> {
    const c = this.get(id)
    if (c.status !== 'deployed' && c.status !== 'shared') throw new Error(`chain ${id} is ${c.status}, not deployed`)
    return Follower.open(this.client(`Follow ${c.name}`), id, this.o.wasm, { store: this.o.followerStore })
  }

  /**
   * Keep a deployed or shared chain's follower live (liveSync) until the returned stop; an open that fails reports `down`.
   * While `me` is locked (SignInNeeded on open, sync or resubscribe) it stops and reports `signed-out`: follow again after sign-in.
   */
  follow(id: string, onState?: (s: LiveState | 'signed-out') => void): () => void {
    let stopped = false, stopLive: (() => void) | undefined, f: Follower | undefined
    const signedOut = <A>(p: Promise<A>) => p.catch((e) => {
      if (e instanceof SignInNeeded && !stopped) { stopped = true; stopLive?.(); onState?.('signed-out') }
      throw e
    })
    // ponytail: a failed open isn't retried; reopen by calling follow again
    signedOut(this.follower(id)).then((fl) => {
      if (stopped) return void fl.dispose()
      f = fl
      const synced = { sync: () => signedOut(fl.sync()), get head() { return fl.head } }
      stopLive = liveSync(synced, () => signedOut(this.client(`Follow ${this.get(id).name}`).subscribeUrl(id)), { onState: (s) => { if (!stopped) onState?.(s) } })
    }, () => { if (!stopped) onState?.('down') })
    return () => { stopped = true; stopLive?.(); void f?.dispose() }
  }

  /**
   * Who may use chain `id` (a read, for any reader): its admin, every other member once with its highest role, and my role
   * (`reader` when only readOpen lets me read). A local chain's from its ChainAccess in the dump, a cloud chain's from the worker.
   */
  async access(id: string): Promise<AccessView> {
    // a chain not in my list (opened by id elsewhere) is read from the worker
    const c = await this.record(id).catch(() => undefined)
    const local = c?.status === 'local' || c?.status === 'unfinished'
    const at = local && await this.accessAt(c, id)
    // a local chain with no ChainAccess yet: its first install makes me its admin (as adminOf)
    const v = !local ? await cloud(this.client(`Read access to ${id}`).nodes(id))
      : at ? await this.onChain(c, (f) => membersOf(f, this.o.me, at)) : { admin: this.o.me, members: [] }
    // the admin address itself (a KeyGroup on root) isn't a person; the keys of its group are, once each, as admins
    const seen = new Set([v.admin.toLowerCase()])
    const members = v.members.flatMap((m) => (seen.has(m.address.toLowerCase()) ? [] : (seen.add(m.address.toLowerCase()), [{ address: m.address, role: m.role }])))
    return { admin: v.admin, members, me: this.isMe(v.admin) || members.some((m) => m.role === 'admin' && this.isMe(m.address)) ? 'admin' : (members.find((m) => this.isMe(m.address))?.role ?? 'reader') }
  }

  /** Let the address `raw` read or write chain `id` (refused before signing: bad address, already a reader / writer / the admin). */
  async grant(id: string, raw: string, role: 'read' | 'write'): Promise<void> {
    const a = address(raw)
    await this.unlock(`Give ${short(a)} ${role} access`)
    const v = await this.access(id)
    const had = hasRole(v, a, role)
    if (had) throw new Error(had)
    if (v.me !== 'admin') return this.refuse(id) // refused before signing; the contract would revert it too
    await this.sendGrant(id, a, role)
  }

  /**
   * Grant each of `addresses` `role` on chain `id`, one send at a time as `grant` would; access is read once. Those that
   * already have it (or are the admin) are skipped, duplicates count once, and a failed send is recorded and the rest still sent.
   */
  async grantMany(id: string, addresses: Address[], role: 'read' | 'write'): Promise<GrantResult> {
    await this.unlock(`Give ${role} access`)
    const v = await this.access(id)
    if (v.me !== 'admin') return this.refuse(id)
    const r: GrantResult = { granted: [], skipped: [], failed: [] }
    const seen = new Set<string>()
    for (const raw of addresses) {
      if (seen.has(raw.toLowerCase())) continue
      seen.add(raw.toLowerCase())
      try {
        const a = address(raw)
        if (hasRole(v, a, role)) { r.skipped.push(raw); continue }
        await this.sendGrant(id, a, role)
        r.granted.push(raw)
      } catch (e) {
        if (e instanceof Error && e.message === 'cancelled') throw e // a cancelled passphrase stops the call, not just this address
        r.failed.push({ address: raw, reason: e instanceof Error ? e.message : String(e) })
      }
    }
    return r
  }

  private sendGrant(id: string, a: Address, role: 'read' | 'write'): Promise<void> {
    return this.accessTxs(id, `Give ${short(a)} ${role} access`, [role === 'read' ? 'addReader' : 'addWriter'], a)
  }

  /** Take every role from the address `raw` on chain `id` (writer, then reader), so it can't read; never the admin or me. */
  async revoke(id: string, raw: string): Promise<void> {
    const a = address(raw)
    await this.unlock(`Remove ${short(a)}`)
    const v = await this.access(id)
    if (same(a, v.admin)) throw new Error('can’t remove the admin')
    if (this.isMe(a)) throw new Error('can’t remove yourself')
    if (v.me !== 'admin') return this.refuse(id)
    await this.accessTxs(id, `Remove ${short(a)}`, ['removeWriter', 'removeReader'], a)
  }

  /** Chain `id`'s contracts (its Aliases entries): root's from its local copy, a local chain's from its dump ([] before its first install); [] for an unfinished chain. */
  async contracts(id: string): Promise<ContractView[]> {
    const c = await this.record(id)
    if (c && (c.status === 'local' ? !c.aliases : c.status === 'unfinished')) return []
    const aliases = c?.status === 'local' ? c.aliases! : (await cloud(this.client(`Read contracts of ${id}`).info(id))).aliases
    return this.onChain(c, (f) => listed(f, this.o.me, aliases))
  }

  /** `fn(args)` of the contract at `address` on chain `id`, called as me; a revert throws. */
  async read(id: string, address: Address, abi: Abi, fn: string, args: unknown[]): Promise<unknown> {
    return this.onChain(await this.record(id), (f) => call(f, this.o.me, address, abi, fn, args))
  }

  /**
   * Send `fn(args)` to the contract at `address` on chain `id`, after the txs on `id` before it; simulated first, so a revert
   * throws its reason before signing. Local: applied to the dump in one block and saved. Cloud: submitted and mined.
   */
  write(id: string, address: Address, abi: Abi, fn: string, args: unknown[]): Promise<void> {
    const { me } = this.o
    const data = encodeFunctionData({ abi, functionName: fn, args } as never)
    const tx = (a: LocalAccount, nonce: number) => a.signTransaction({ ...TX, nonce, to: address, data, gas: 10_000_000n })
    return this.serial(async () => {
      const c = await this.record(id)
      if (c?.status === 'local') return this.localTxs(c, fn, [{ to: address, data, abi }])
      await this.unlock(`${fn} on ${c?.name ?? id}`)
      await this.onChain(c, (f) => simulate(f, me, address, data, abi))
      const client = this.client(`${fn} on ${c?.name ?? id}`)
      mined(await client.submit(id, [await tx(client.account!, await client.nonce(id))]))
    }, id)
  }

  /**
   * Install the built-in HTTP API `a.name` serving `a.target` with mapping `a.routes` (as `install`; refused before signing
   * with the mapping's parse error). Its Aliases params are `[target]`: the routes live in the contract.
   */
  async addApi(id: string, a: { name: string; target: Address; routes: string }): Promise<ContractView> {
    parseMapping(a.routes)
    const recipe = formatRecipe({ kind: 'builtin', id: 'http-api', sha256: await sha256Hex(hexToBytes(HttpApi.bytecode)) })
    return this.install(id, { name: a.name, abi: HttpApi.abi, bytecode: HttpApi.bytecode, args: [a.target, a.routes], recipe, params: JSON.stringify([a.target]) })
  }

  /** API `name` on chain `id`: its target, routes and roles (a read, as me). */
  async api(id: string, name: string): Promise<ApiView> {
    const at = await this.apiAt(id, name)
    return this.onChain(await this.record(id), async (f) => {
      const get = <A>(fn: string) => call<A>(f, this.o.me, at, HttpApi.abi, fn)
      const [target, routes, admin, editors, callers] = await Promise.all([get<Address>('target'), get<string>('routes'), get<Address>('admin'), get<Address[]>('editors'), get<Address[]>('callers')])
      return { target, routes, admin, editors, callers }
    })
  }

  /** Replace API `name`'s routes (as `write`; refused before signing: the mapping's parse error, `editors only`). */
  async setApiRoutes(id: string, name: string, routes: string): Promise<void> {
    parseMapping(routes)
    await this.unlock(`Edit ${name}`, id)
    await this.write(id, await this.apiAt(id, name), HttpApi.abi, 'setRoutes', [routes])
  }

  /** Make `who` an editor or caller of API `name`, or not (as `write`; refused before signing: `admin only`). */
  async setApiRole(id: string, name: string, who: Address, role: 'editor' | 'caller', on: boolean): Promise<void> {
    await this.unlock(`Edit ${name}`, id)
    await this.write(id, await this.apiAt(id, name), HttpApi.abi, role === 'editor' ? 'setEditor' : 'setCaller', [who, on])
  }

  /**
   * GET `path`?`query` of API `name` as me, answered as the worker would: a local chain's by serveApi on its dump, a cloud
   * chain's by the worker (signed).
   */
  async callApi(id: string, name: string, path: string, query = ''): Promise<{ status: number; body: unknown }> {
    const c = await this.record(id)
    if (c?.status !== 'local') return this.client(`Call ${name} on ${c?.name ?? id}`).getApi(id, name, path, query)
    const { me, wasm } = this.o
    return withNode(wasm, c.dump, (n) => serveApi({
      call: (to, data, from) => callAs(n, from, to, data),
      alias: async (a) => {
        const t = c.aliases && (await call<Alias>(reader(n), me, c.aliases, Aliases.abi as Abi, 'get', [a])).target
        return t && BigInt(t) !== 0n ? t : undefined
      },
    }, me, name, path, new URLSearchParams(query)))
  }

  /** API `name`'s address on chain `id` (`no such API`). */
  private async apiAt(id: string, name: string): Promise<Address> {
    const at = (await this.contracts(id)).find((c) => c.name === name)?.address
    if (!at) throw new Error('no such API')
    return at
  }

  /**
   * The contract at `address`'s events on chain `id` that `abi` decodes, newest first, at most `limit`. A local chain's from
   * its dump; a cloud chain's from the worker's blocks (a cloud copy boots from state without receipts).
   */
  async events(id: string, address: Address, abi: Abi, limit = 20): Promise<EventView[]> {
    const c = await this.record(id)
    const logs = (c?.status === 'local'
      ? await withNode(this.o.wasm, c.dump, (n) => n.request({ method: 'eth_getLogs', params: [{ address, fromBlock: '0x0' }] }))
      : await this.cloudLogs(id, address)) as Log[]
    return parseEventLogs({ abi, logs }).reverse().slice(0, limit)
      .map((l) => ({ name: l.eventName as string, args: l.args as Record<string, unknown>, block: Number(l.blockNumber), tx: l.transactionHash! }))
  }

  /**
   * Chain `id`'s identity: null until Aliases has `me`, `profile` and `sessions`; `'unsupported'`
   * when its ChainAccess predates sessions (no `sessions()`), where identity can't be set up.
   */
  async identity(id: string): Promise<IdentityView | null | 'unsupported'> { const r = await this.lookup(id); return r === 'unsupported' ? r : r?.v ?? null }

  /**
   * Set up identity on chain `id` (the admin's): install a `me` KeyGroup with my key (its name is edited in Key entries), a Profile of it
   * and a Session of that (each skipped when its alias is there, so an interrupted setup resumes), then point ChainAccess at the Session.
   */
  async setupIdentity(id: string): Promise<IdentityView> {
    await this.unlock('Set up identity', id)
    if ((await this.lookup(id)) === 'unsupported') throw new Error(OLD_CHAIN)
    const cs = await this.contracts(id)
    const at = async (name: string, k: { abi: Abi; bytecode: Hex }, recipe: string, args: unknown[]) => cs.find((c) => c.name === name)?.address
      ?? (await this.install(id, await builtin(name, k, recipe, args))).address
    const me = await at('me', KeyGroup, 'key-group', [this.o.me, salt(), await this.indexOf(id)])
    const profile = await at('profile', Profile, 'profile', [me])
    const sessions = await at('sessions', Session, 'sessions', [profile, salt()])
    const { v, access } = await this.identityOf(id)
    if (!v.on) await this.calls(id, 'Turn on sessions', [{ to: access, abi: ChainAccess.abi, fn: 'setSessions', args: [sessions] }])
    return { ...v, on: true }
  }

  /** Chain `id`'s key groups (Aliases entries of the `key-group` recipe) with their keys: `me` first, then in Aliases order. */
  async keyGroups(id: string): Promise<KeyGroupView[]> {
    const cs = await this.contracts(id), gs = cs.filter(isKeyGroup), entries = entriesOf(cs)
    const ordered = [...gs.filter((g) => g.name === 'me'), ...gs.filter((g) => g.name !== 'me')]
    return this.onChain(await this.record(id), (f) => Promise.all(ordered.map(async ({ name, address, meta }) => ({ name, address, meta, keys: await keysOf(f, this.o.me, address, entries) }))))
  }

  /**
   * Install a KeyGroup `name` on chain `id` (as `install`) whose first key is `first.raw` (an address or 0x04 public key); its
   * entry (`first.name`, wallet `first.wallet`) registered in the same submit, before, when it has none and I may write `keys`.
   */
  async createKeyGroup(id: string, name: string, first: { raw: string; name: string; wallet: string }): Promise<KeyGroupView> {
    const key = keyAddress(first.raw)
    if (!key) throw new Error('bad key')
    await this.unlock(`Create ${name}`, id)
    const pre = await this.registration(id, key, first.raw, first.name, first.wallet, this.o.me)
    const c = await this.install(id, await builtin(name, KeyGroup, 'key-group', [key, salt(), await this.indexOf(id)]), pre ? [pre] : [])
    const entries = entriesOf(await this.contracts(id))
    return { name, address: c.address, meta: c.meta, keys: await this.onChain(await this.record(id), (f) => keysOf(f, this.o.me, c.address, entries)) }
  }

  /** Unlist key group `name` from chain `id`'s Aliases, as the chain admin (the contract stays); kept names (see KEPT) are refused. A key group only; else `uninstall`. */
  async removeKeyGroup(id: string, name: string): Promise<void> {
    return this.uninstall(id, name, isKeyGroup, 'no such key group')
  }

  /** Unlist `name` from chain `id`'s Aliases, as the chain admin (the contract stays). Kept names are refused before any unlock. */
  async uninstall(id: string, name: string, only: (c: ContractView) => boolean = () => true, missing = 'no such contract'): Promise<void> {
    if (KEPT.includes(name)) throw new Error(`${name} can't be removed`)
    await this.unlock(`Remove ${name}`, id)
    if (!(await this.contracts(id)).some((c) => c.name === name && only(c))) throw new Error(missing)
    const r = await this.record(id)
    const { aliases } = r?.status === 'local' ? { aliases: r.aliases! } : await cloud(this.client(`Read ${id}`).info(id))
    await this.calls(id, `Remove ${name}`, [{ to: aliases, abi: Aliases.abi as Abi, fn: 'remove', args: [name] }])
  }

  /** Whether chain `id`'s Aliases keeps metadata (has `metas()`); false on an older one, where setMeta and move revert. A chain with no Aliases yet gets the current one: true. */
  async metaSupported(id: string): Promise<boolean> {
    const aliases = await this.aliasesOf(id)
    return !aliases || (await this.onChain(await this.record(id), (f) => metasOf(f, this.o.me, aliases))) !== null
  }

  /** Merge `meta` into `name`'s stored meta on chain `id` (unknown stored keys kept; a key given as undefined is cleared), as the chain admin. */
  async setMeta(id: string, name: string, meta: Meta): Promise<void> {
    const c = (await this.contracts(id)).find((x) => x.name === name)
    if (!c) throw new Error('no such alias')
    await this.writeMetas(id, `Edit ${name}`, [{ name, meta: { ...c.meta, ...meta } }])
  }

  /**
   * Move `name` past its neighbour in display order (`dir` -1 up: inserted just before it; 1 down: swapped with it) on chain `id`, as
   * the chain admin, in one block; with `among`, the neighbour is the next name in it (others skipped, e.g. the app's visible list). Every contract gets its index
   * as its position, and only those whose position changes are written (two for an adjacent move; an up-move past skipped names
   * rewrites every contract between the two places). At an end
   * (of `among`): nothing, no write.
   */
  async move(id: string, name: string, dir: -1 | 1, among?: string[]): Promise<void> {
    const cs = byPosition(await this.contracts(id)), i = cs.findIndex((c) => c.name === name)
    if (i < 0) throw new Error('no such alias')
    let j = i + dir
    while (among && j >= 0 && j < cs.length && !among.includes(cs[j]!.name)) j += dir
    if (j < 0 || j >= cs.length) return
    // up: just before the neighbour, so a collection passed over keeps its rows' order; down: a swap, so a row never moves its collection's anchor
    if (dir < 0) cs.splice(j, 0, ...cs.splice(i, 1))
    else [cs[i], cs[j]] = [cs[j]!, cs[i]!]
    await this.renumber(id, `Move ${name}`, cs)
  }

  /** Display order on chain `id`: `names` first, in that order (`no such alias` for one not there), then the rest in their current order; as `move`, one block, only changed positions written. */
  async reorder(id: string, names: string[]): Promise<void> {
    const cs = byPosition(await this.contracts(id))
    const head = names.map((n) => cs.find((c) => c.name === n) ?? (() => { throw new Error('no such alias') })())
    await this.renumber(id, 'Reorder', [...new Set(head), ...cs.filter((c) => !head.includes(c))])
  }

  /** Give each of `cs` its index as position, writing only those that change. */
  private renumber(id: string, purpose: string, cs: ContractView[]) {
    return this.writeMetas(id, purpose, cs.flatMap((c, k) => (c.meta.position === k ? [] : [{ name: c.name, meta: { ...c.meta, position: k } }])))
  }

  /** setMeta calls on chain `id`'s Aliases, from me (the chain admin), as uninstall's remove. */
  // ponytail: one setMeta tx per change in one submit; the router caps a submit at MAX_SUBMIT_TXS = 256, so a first move on a chain with more contracts fails; batch when that matters
  private async writeMetas(id: string, purpose: string, ms: { name: string; meta: Meta }[]): Promise<void> {
    if (!ms.length) return
    await this.unlock(purpose, id)
    const aliases = (await this.aliasesOf(id))!
    await this.calls(id, purpose, ms.map(({ name, meta }) => ({ to: aliases, abi: Aliases.abi as Abi, fn: 'setMeta', args: [name, JSON.stringify(meta)] })))
  }

  /** The policy rules whose key set is `keySet` on chain `id`, by target alias then label ([] without a policy). */
  async controls(id: string, keySet: Address): Promise<ControlView[]> {
    const cs = await this.contracts(id), policy = named(cs, 'policy', 'policy')
    if (!policy) return []
    const rules = await this.onChain(await this.record(id), (f) => call<{ target: Address; action: Hex }[]>(f, this.o.me, policy, Policy.abi, 'rulesFor', [keySet]))
    return rules.map(({ target, action }) => {
      const c = cs.find((x) => same(x.address, target))
      const abi = c && BUILTIN_ABIS[parseRecipe(c.recipe)?.id ?? '']
      const fn = abi?.find((i) => i.type === 'function' && toFunctionSelector(i) === action)
      return { target, alias: same(target, zeroAddress) ? 'all contracts' : c?.name, action,
        label: action === WRITE ? 'write' : action === READ ? 'read' : fn && 'name' in fn ? fn.name : action }
    }).sort((a, b) => (a.alias ?? '~').localeCompare(b.alias ?? '~') || a.label.localeCompare(b.label) || a.target.localeCompare(b.target))
  }

  /**
   * The key set that governs `contract` on chain `id` (its WRITE rule, else the chain-wide one), with its alias; null when none,
   * no policy, or `contract` isn't Guarded by the chain's policy (its `policy()` differs or reverts: a KeyGroup governs itself).
   */
  async governedBy(id: string, contract: Address): Promise<{ keySet: Address; alias?: string } | null> {
    const cs = await this.contracts(id), policy = named(cs, 'policy', 'policy'), { me } = this.o
    if (!policy) return null
    const keySet = await this.onChain(await this.record(id), async (f) => {
      // as `eligible`: only a Guarded contract asks the policy
      if (!(await call<Address>(f, me, contract, KeyEntries.abi, 'policy').then((p) => same(p, policy), () => false))) return zeroAddress
      return call<Address>(f, me, policy, Policy.abi, 'ruleOf', [contract, WRITE])
    })
    return same(keySet, zeroAddress) ? null : { keySet, alias: cs.find((c) => same(c.address, keySet))?.name }
  }

  /**
   * Who may sign `action` (a selector; anything else counts as WRITE) on `contract` on chain `id`. A contract guarded by the
   * chain's `policy`: the members of the listed key group its rule resolves to. Else a key group's own members for that
   * group, else the chain's `me` members (on root, also Onboarding's issuers).
   */
  async eligible(id: string, contract: Address, action: string): Promise<KeyView[]> {
    const cs = await this.contracts(id), policy = named(cs, 'policy', 'policy'), { me } = this.o
    const ruled = policy && await this.onChain(await this.record(id), async (f) => {
      // only Guarded contracts ask the policy; KeyGroups (and the rest, until plan 39) govern themselves
      if (!(await call<Address>(f, me, contract, KeyEntries.abi, 'policy').then((p) => same(p, policy), () => false))) return
      const rule = await call<Address>(f, me, policy, Policy.abi, 'ruleOf', [contract, /^0x[0-9a-fA-F]{8}$/.test(action) ? action : WRITE])
      const g = cs.find((c) => same(c.address, rule) && isKeyGroup(c))
      return g ? keysOf(f, me, g.address, entriesOf(cs)) : []
    })
    if (ruled) return ruled
    const g = cs.find((c) => same(c.address, contract) && isKeyGroup(c))
    if (g && g.name !== 'me') return this.onChain(await this.record(id), (f) => keysOf(f, this.o.me, g.address, entriesOf(cs)))
    return (await this.identityOf(id)).v.keys
  }

  /** The wallet id that holds `k`: its recorded one if registered, else (none, or one removed from the app) the default. */
  walletOf(k: KeyView): string { return this.o.wallets.get(k.walletId).ok ? k.walletId : this.o.defaultWallet }

  /** The registered wallets holding a key eligible for actions on `contract` on chain `id`: the default first, then as registered. */
  async signers(id: string, contract: Address): Promise<{ id: string; label: string }[]> {
    const held = new Set((await this.eligible(id, contract, '')).map((k) => this.walletOf(k)))
    const list = this.o.wallets.list().filter((x) => held.has(x.id))
    return [...list.filter((x) => x.id === this.o.defaultWallet), ...list.filter((x) => x.id !== this.o.defaultWallet)]
  }

  /**
   * Add the key `raw` (an address or 0x04 public key) to key group `group` (default `me`), signed through wallet `signWith` by a
   * member of that group; to `me`, also make it a writer and deployer (admin only). Its entry (`name`, wallet `keyWallet`) is
   * registered in the same submit, before the add, when it has none and the signer may write `keys`.
   */
  async addKey(id: string, raw: string, name: string, keyWallet: string, signWith?: string, group?: Address): Promise<void> {
    const key = keyAddress(raw)
    if (!key) throw new Error('bad key')
    await this.unlock(`Add ${name}`, id)
    const t = await this.target(id, group)
    return this.act(id, `Add ${name} to ${t.label}`, { to: t.at, abi: KeyGroup.abi, fn: 'add', args: [key] },
      t.me && !(await this.groupAdmin(id, t.at)) ? { to: t.access, abi: ChainAccess.abi, fn: 'addDeployer', args: [key] } : undefined, signWith,
      (by) => this.registration(id, key, raw, name, keyWallet, by))
  }

  /** Chain `id`'s `keys` entries ([] without one), each with the listed key groups holding its key. */
  async keyEntries(id: string): Promise<KeyEntryView[]> {
    const cs = await this.contracts(id), entries = entriesOf(cs), { me } = this.o
    if (!entries) return []
    return this.onChain(await this.record(id), async (f) => {
      const groups = await Promise.all(cs.filter(isKeyGroup).map(async (g) => ({ name: g.name, members: await call<Address[]>(f, me, g.address, KeyGroup.abi, 'members') })))
      return (await call<Entry[]>(f, me, entries, KeyEntries.abi, 'entries')).map((e) => ({
        key: e.key, publicKey: e.publicKey === '0x' ? '' : e.publicKey, algorithm: e.algorithm, name: e.name, walletId: e.walletId, addedAt: Number(e.addedAt),
        groups: groups.filter((g) => g.members.some((m) => same(m, e.key))).map((g) => g.name),
      }))
    })
  }

  /**
   * Where `key` is used on each of my chains, by chain name: its Key entry (`has`, `entry`) and the listed key groups holding it
   * (Aliases `groupsOf`, an index any contract can write to, so kept to listed key groups). A chain that can't be read (removed, gone,
   * no access) is left out; SignInNeeded (signed out) and other errors reject.
   */
  async keyUse(key: Address): Promise<KeyUse[]> {
    const { me } = this.o
    const uses = await Promise.all(this.chains().map(async ({ id, name }): Promise<KeyUse | undefined> => {
      try {
        const aliases = await this.aliasesOf(id)
        if (!aliases) return { chain: id, name, groups: [] }
        return await this.onChain(await this.record(id), async (f) => {
          const cs = await listed(f, me, aliases), entries = entriesOf(cs)
          const [has, held] = await Promise.all([
            entries ? call<boolean>(f, me, entries, KeyEntries.abi, 'has', [key]) : false,
            // an Aliases from before plan 50 keeps no index
            call<Address[]>(f, me, aliases, Aliases.abi as Abi, 'groupsOf', [key]).catch((e) => { if (absent(e)) return []; throw e }),
          ])
          const e = has ? await call<Entry>(f, me, entries!, KeyEntries.abi, 'entry', [key]) : undefined
          const groups = cs.filter((g) => isKeyGroup(g) && held.some((h) => same(h, g.address))).map((g) => ({ name: g.name, ...(g.meta.label?.trim() && { label: g.meta.label.trim() }), address: g.address }))
          return { chain: id, name, ...(e && { entry: { name: e.name, walletId: e.walletId } }), groups }
        })
      } catch (e) {
        // left out: a chain that can't be read (removed, gone, no access); signed out and anything else is the caller's to show
        if (e instanceof FollowerRemoved || e instanceof FollowerGone || noSuchChain(e) || noAccess(e)) return undefined
        throw e
      }
    }))
    return uses.filter((u) => u !== undefined).sort((a, b) => a.name.localeCompare(b.name))
  }

  /** Register `raw` (an address, or a 0x04 public key, which is stored) in chain `id`'s `keys`, signed through wallet `signWith`; a revert throws its reason before signing. */
  async registerKey(id: string, raw: string, name: string, walletId: string, signWith?: string): Promise<void> {
    const key = keyAddress(raw)
    if (!key) throw new Error('bad key')
    await this.unlock(`Register ${name}`, id)
    await this.act(id, `Register ${name}`, entryCall(await this.keysAt(id), key, publicKeyIn(raw), name, walletId), undefined, signWith)
  }

  async updateKeyEntry(id: string, key: Address, name: string, walletId: string, signWith?: string): Promise<void> {
    await this.unlock(`Edit ${name}`, id)
    await this.act(id, `Edit ${name}`, { to: await this.keysAt(id), abi: KeyEntries.abi, fn: 'update', args: [key, name, walletId] }, undefined, signWith)
  }

  async removeKeyEntry(id: string, key: Address, signWith?: string): Promise<void> {
    await this.unlock(`Remove the entry of ${short(key)}`, id)
    await this.act(id, `Remove the entry of ${short(key)}`, { to: await this.keysAt(id), abi: KeyEntries.abi, fn: 'remove', args: [key] }, undefined, signWith)
  }

  /** Chain `id`'s Key Entries (`no key entries on this chain`). */
  private async keysAt(id: string): Promise<Address> {
    const at = entriesOf(await this.contracts(id))
    if (!at) throw new Error('no key entries on this chain')
    return at
  }

  /** The register of `key`'s entry when chain `id` has `keys`, `key` has no entry there, and `by` may register; else none. */
  private async registration(id: string, key: Address, raw: string, name: string, walletId: string, by: Address): Promise<Call | undefined> {
    const entries = entriesOf(await this.contracts(id))
    if (!entries || await this.read(id, entries, KeyEntries.abi, 'has', [key])) return
    const x = entryCall(entries, key, publicKeyIn(raw), name, walletId)
    return (await this.eligible(id, entries, selector(x))).some((k) => same(k.key, by)) ? x : undefined
  }

  /** Remove `key` from key group `group` (default `me`), signed through wallet `signWith` (as addKey); from `me`, also take its writer (and deployer) role. */
  async removeKey(id: string, key: Address, signWith?: string, group?: Address): Promise<void> {
    await this.unlock(`Remove ${short(key)}`, id)
    const t = await this.target(id, group)
    return this.act(id, `Remove ${short(key)} from ${t.label}`, { to: t.at, abi: KeyGroup.abi, fn: 'remove', args: [key] },
      t.me && !(await this.groupAdmin(id, t.at)) ? { to: t.access, abi: ChainAccess.abi, fn: 'removeWriter', args: [key] } : undefined, signWith)
  }

  /** The key group `group` (default `me`) on chain `id` that addKey / removeKey change (`no such key group`). */
  private async target(id: string, group?: Address) {
    const g = group && (await this.contracts(id)).find((c) => same(c.address, group) && isKeyGroup(c))
    if (group && !g) throw new Error('no such key group')
    if (!g || g.name === 'me') {
      const { v, access } = await this.identityOf(id)
      return { at: v.keyGroup, me: true, label: 'your keys', access }
    }
    return { at: g.address, me: false, label: g.name, access: zeroAddress }
  }

  /** Whether ChainAccess's admin is `keyGroup` (root): its members are admins by membership, so no role txs are needed. */
  private async groupAdmin(id: string, keyGroup: Address): Promise<boolean> {
    return same((await this.access(id)).admin, keyGroup)
  }

  /** Every session on chain `id`, its grants named from Aliases where they can be. */
  async sessions(id: string): Promise<SessionView[]> {
    const { v, cs } = await this.identityOf(id)
    type Info = Omit<SessionView, 'expiry' | 'approvedAt'> & { expiry: bigint; approvedAt: bigint }
    const all = await this.onChain(await this.record(id), (f) => call<Info[]>(f, this.o.me, v.sessions, Session.abi, 'all'))
    return all.map((s) => ({
      ...s, expiry: Number(s.expiry), approvedAt: Number(s.approvedAt),
      grants: s.grants.map((g) => ({ ...g, name: cs.find((c) => same(c.address, g.target))?.name })),
    }))
  }

  /** Approve session key `a.key` for the site `a.origin` until `a.expiry` (seconds), signed through wallet `signWith`; a revert throws its reason (`key belongs to another site`). */
  async approveSession(id: string, a: { key: Address; origin: string; expiry: number; chainWrite: boolean; grants: SessionGrant[] }, signWith?: string): Promise<void> {
    await this.unlock(`Approve a session for ${a.origin}`, id)
    const { v } = await this.identityOf(id)
    return this.act(id, `Approve a session for ${a.origin}`, { to: v.sessions, abi: Session.abi, fn: 'approve', args: [a.key, siteHash(a.origin, a.key), BigInt(a.expiry), a.chainWrite, a.grants] }, undefined, signWith)
  }

  async revokeSession(id: string, key: Address, signWith?: string): Promise<void> {
    await this.unlock(`Revoke session ${short(key)}`, id)
    const { v } = await this.identityOf(id)
    return this.act(id, `Revoke session ${short(key)}`, { to: v.sessions, abi: Session.abi, fn: 'revoke', args: [key] }, undefined, signWith)
  }

  /**
   * A grant from wallet `signWith` to use `contract` on chain `id` for the site `origin`. A session-mode grant also approves
   * `me` as the site's session key, for SESSION_DAYS, reading and writing `contract` (that Session.approve signed through the grant).
   */
  async sessionGrant(id: string, contract: Address, purpose: string, origin: string, signWith?: string): Promise<Grant> {
    await this.unlock(purpose, id)
    const { v } = await this.identityOf(id)
    const { wallet, keys } = await this.holder(id, contract, 'session', signWith)
    const { chainId, salt } = await this.domainOf(id, v.sessions)
    const r: GrantRequest = { chain: id, chainId, salt, contract, session: v.sessions, purpose, keys }
    const g = this.checked(r, await wallet.grant(r))
    if (g.mode !== 'session') return g
    const { me } = this.o
    const expiry = BigInt(Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400)
    const x: Call = { to: v.sessions, abi: Session.abi, fn: 'approve', args: [me, siteHash(origin, me), expiry, false, [{ target: contract, read: true, write: true }]] }
    await this.serial(async () => this.submitTxs(id, purpose, [await this.signed(id, purpose, g, x)]), id)
    return g
  }

  /**
   * Wallet `signWith` (the default if none) and the keys eligible for `action` on `contract` on chain `id` recorded as its;
   * refused when it isn't registered or holds none of them.
   */
  private async holder(id: string, contract: Address, action: string, signWith = this.o.defaultWallet): Promise<{ wallet: Wallet; keys: Address[] }> {
    const w = this.o.wallets.get(signWith)
    if (!w.ok) throw new Error(`No wallet "${signWith}" is set up in this app.`)
    const keys = (await this.eligible(id, contract, action)).filter((k) => this.walletOf(k) === signWith).map((k) => k.key)
    if (!keys.length) throw new Error(`No key on this chain is held by ${w.label}.`)
    return { wallet: w.wallet, keys }
  }

  /**
   * `x` on chain `id` as an Action signed through a grant from wallet `signWith`, with `role` (a ChainAccess call from `me`)
   * after it in the same submit; `pre(signer)`, if a call, goes first, signed by the same key through its own grant. The same
   * on every chain; only the send differs (submitTxs).
   */
  private async act(id: string, purpose: string, x: Call, role?: Call, signWith?: string, pre?: (by: Address) => Promise<Call | undefined>): Promise<void> {
    return this.serial(async () => {
      const { wallet, keys } = await this.holder(id, x.to, selector(x), signWith)
      const a = await this.signedThrough(id, purpose, wallet, keys, x, role)
      const p = await pre?.(a.by)
      const b = p && await this.signedThrough(id, purpose, wallet, [a.by], p)
      await this.submitTxs(id, purpose, [...(b ? [b] : []), a, ...(role ? [{ to: role.to, data: encode(role) }] : [])])
    }, id)
  }

  /**
   * `x`'s `act` tx, signed through a grant from `wallet` for one of `keys` (cached per wallet, chain and contract); a cached grant
   * the wallet has revoked or forgotten is dropped and asked for once more. Inside serial(…, id).
   */
  private async signedThrough(id: string, purpose: string, wallet: Wallet, keys: Address[], x: Call, role?: Call) {
    const { chainId, salt } = await this.domainOf(id, x.to)
    const r: GrantRequest = { chain: id, chainId, salt, contract: x.to, functions: [selector(x)], purpose, keys }
    const cache = this.grants.get(wallet) ?? new Map<string, Grant>()
    this.grants.set(wallet, cache)
    const slot = `${id}|${x.to.toLowerCase()}`
    // a cached grant for another function of this contract, or for a key no longer eligible, isn't this one's
    const had = cache.get(slot)
    const cached = had && sameScope(had.scope, r) && r.keys.some((k) => same(k, had.key.address)) ? had : undefined
    const ask = async () => {
      cache.delete(slot)
      const g = await this.walletGrant(wallet, r)
      cache.set(slot, g)
      return g
    }
    try {
      return await this.signed(id, purpose, cached ?? await ask(), x, role)
    } catch (e) {
      if (!cached || !(e instanceof WalletError && (e.code === 'revoked' || e.code === 'not-found'))) throw e
      return this.signed(id, purpose, await ask(), x, role)
    }
  }

  /** A wallet-mode grant from `wallet` for `r` (an identity action is signed by the wallet's key itself, never through a session). */
  private async walletGrant(wallet: Wallet, r: GrantRequest): Promise<Grant> {
    const g = this.checked(r, await wallet.grant(r))
    if (g.mode !== 'wallet') {
      await g.revoke().catch(() => {})
      throw new Error('This wallet offered a session; identity changes need the wallet\'s own signature.')
    }
    return g
  }

  /** `g` if it's a grant for `r`: one of `r.keys`, over `r`'s scope; else the refusal. */
  private checked(r: GrantRequest, g: Grant): Grant {
    if (!r.keys.some((k) => same(k, g.key.address))) throw new Error(`This wallet's key isn't one this chain allows for ${r.purpose}.`)
    if (!sameScope(g.scope, r)) throw new Error('The wallet granted a different scope than was asked.')
    return g
  }

  /** `to`'s EIP-712 domain on chain `id` (its `eip712Domain()`; KeyGroup's ABI for a Session's too, as in sendAct). */
  private async domainOf(id: string, to: Address) {
    return (await this.onChain(await this.record(id), (f) => pendingAction(f, id, this.o.me, '', to, KeyGroup.abi, '0x'))).typedData.domain
  }

  /**
   * `x` simulated as `g`'s key (and `role` as `me`), so a revert throws before signing; signed through `g`, the signature
   * checked as `g`'s key's: its `act` tx from `me` (`by`: the signer). Inside serial(…, id).
   */
  private async signed(id: string, purpose: string, g: Grant, x: Call, role?: Call): Promise<{ by: Address; to: Address; data: Hex }> {
    const by = g.key.address
    const p = await this.onChain(await this.record(id), async (f) => {
      await simulate(f, by, x.to, encode(x), x.abi)
      if (role) await simulate(f, this.o.me, role.to, encode(role), role.abi)
      return pendingAction(f, id, by, purpose, x.to, x.abi, encode(x))
    })
    const sig = await g.signer().sign({ kind: 'typed', typedData: p.typedData } as Payload, purpose)
    if (!await checkSignature(p, sig)) throw new Error(`That signature isn’t from ${short(by)}.`)
    return { by, to: p.to, data: actData(p, sig) }
  }

  /**
   * `txs` from `me` to chain `id` in one submit (a local chain's: in one block on its dump, unsimulated: the caller simulated
   * them); a revert throws (a cloud one its reason). Inside serial(…, id).
   */
  private async submitTxs(id: string, purpose: string, txs: { to: Address; data: Hex }[]): Promise<void> {
    const r = await this.record(id)
    if (r?.status === 'local') return this.localTxs(r, purpose, txs, 0)
    const client = this.client(purpose)
    const nonce = await client.nonce(id)
    const signed: Hex[] = []
    for (const [i, x] of txs.entries()) signed.push(await client.account!.signTransaction({ ...TX, nonce: nonce + i, to: x.to, data: x.data, gas: 10_000_000n }))
    mined(await client.submit(id, signed))
  }

  /** The node URL a site sends chain `id`'s requests to: this workspace's worker. */
  nodeUrl(_id: string): string { return this.o.workerUrl }

  /** `identity(id)` with the chain's ChainAccess and contracts, or `'unsupported'` (ChainAccess has no `sessions()`). */
  private async lookup(id: string): Promise<{ v: IdentityView; access: Address; cs: ContractView[] } | null | 'unsupported'> {
    const c = await this.record(id)
    const access = await this.accessAt(c, id)
    if (!access) return null
    const cs = await this.contracts(id)
    const [keyGroup, profile, sessions] = ['me', 'profile', 'sessions'].map((n) => cs.find((x) => x.name === n)?.address)
    return this.onChain(c, async (f) => {
      const on = await call<Address>(f, this.o.me, access, ChainAccess.abi, 'sessions').catch((e) => { if (absent(e)) return 'unsupported' as const; throw e })
      if (on === 'unsupported') return on
      if (!keyGroup || !profile || !sessions) return null
      return { v: { keyGroup, profile, sessions, on: same(on, sessions), keys: await keysOf(f, this.o.me, keyGroup, entriesOf(cs)) }, access, cs }
    })
  }

  private async identityOf(id: string) {
    const r = await this.lookup(id)
    if (r === 'unsupported') throw new Error(OLD_CHAIN)
    if (!r) throw new Error('no identity on this chain')
    return r
  }

  /**
   * `calls` from `me` to chain `id`, after the txs on `id` before it; the first `sim` (all by default) simulated first, so a
   * revert throws its reason before signing (later ones may depend on earlier ones' effects). Cloud: one submit. Local:
   * applied to the dump in one block, then saved.
   */
  private calls(id: string, purpose: string, calls: Call[], sim = calls.length): Promise<void> {
    return this.serial(async () => {
      const txs = calls.map((x) => ({ to: x.to, data: encode(x), abi: x.abi }))
      const r = await this.record(id)
      if (r?.status === 'local') return this.localTxs(r, purpose, txs, sim)
      await this.onChain(r, async (f) => { for (const x of txs.slice(0, sim)) await simulate(f, this.o.me, x.to, x.data, x.abi) })
      await this.submitTxs(id, purpose, txs)
    }, id)
  }

  /** `txs` from `me` on local chain `r`'s dump, the first `sim` simulated first, then in one block; the dump saved. Inside serial(…, r.id). */
  private localTxs(r: ChainRecord, purpose: string, txs: { to: Address; data: Hex; abi?: Abi }[], sim = txs.length): Promise<void> {
    const { keys, me, wasm } = this.o
    return withNode(wasm, r.dump, async (n) => {
      for (const x of txs.slice(0, sim)) await simulate(reader(n), me, x.to, x.data, x.abi)
      const nonce = await nonceOf(n, me)
      const signed = await (await keys.resolve(me, `${purpose} on ${r.name}`)).withSigner((a) =>
        Promise.all(txs.map((x, i) => a.signTransaction({ ...TX, nonce: nonce + i, to: x.to, data: x.data, gas: 10_000_000n }))))
      for (const t of signed) await n.request({ method: 'eth_sendRawTransaction', params: [t] })
      await n.mine()
      for (const t of signed) if (!(await succeeded(n, t))) throw new Error('tx reverted')
      await this.put({ ...(await this.stored(r.id)), dump: await n.dumpState() })
    })
  }

  /** This browser's drafts (every key's), newest first. */
  async drafts(): Promise<Draft[]> {
    return (await this.o.storage.loadDrafts()).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  /** Save a new draft (no `id`) or replace one; its `updatedAt` is after every other draft's. */
  async saveDraft(d: { id?: string; name: string; source: string; from?: string; routes?: string }): Promise<Draft> {
    const all = await this.o.storage.loadDrafts()
    const draft = { ...d, id: d.id ?? crypto.randomUUID(), updatedAt: Math.max(Date.now(), ...all.map((x) => x.updatedAt + 1)) }
    await this.o.storage.saveDraft(draft)
    return draft
  }

  async deleteDraft(id: string): Promise<void> { await this.o.storage.removeDraft(id) }

  /** Every contact and group; the first call creates the self contact. */
  async contacts(): Promise<{ contacts: Contact[]; groups: Group[] }> {
    const { storage } = this.o
    let contacts = await storage.loadContacts()
    if (!contacts.some((c) => c.id === SELF_ID)) {
      const me: Contact = { id: SELF_ID, kind: 'self', name: 'You', color: PALETTE[0], source: 'manual', keys: [], url: '', urlKeys: [] }
      await storage.saveContact(me)
      contacts = [me, ...contacts]
    }
    return { contacts, groups: await storage.loadGroups() }
  }

  /** A new contact (no `id`: gets an id and the next palette colour) or a replacement. */
  async saveContact(c: Omit<Contact, 'id' | 'color'> & { id?: string; color?: string }): Promise<Contact> {
    const contact = { ...c, id: c.id ?? crypto.randomUUID(), color: c.color ?? PALETTE[(await this.o.storage.loadContacts()).length % PALETTE.length] }
    await this.o.storage.saveContact(contact)
    return contact
  }

  /** Removes the contact and drops it from every group (the groups stay). */
  async removeContact(id: string): Promise<void> {
    const refusal = checkDeleteContact(id)
    if (refusal) throw new Error(refusal)
    for (const g of await this.o.storage.loadGroups()) {
      if (g.members.includes(id)) await this.o.storage.saveGroup({ ...g, members: g.members.filter((m) => m !== id) })
    }
    await this.o.storage.removeContact(id)
  }

  async saveGroup(g: Omit<Group, 'id' | 'color'> & { id?: string; color?: string }): Promise<Group> {
    const group = { ...g, id: g.id ?? crypto.randomUUID(), color: g.color ?? PALETTE[(await this.o.storage.loadGroups()).length % PALETTE.length] }
    await this.o.storage.saveGroup(group)
    return group
  }

  async removeGroup(id: string): Promise<void> { await this.o.storage.removeGroup(id) }

  /** Fetches a url contact's keys. A failure keeps the last `urlKeys` and records `fetchError`; the contact is saved either way. */
  async fetchKeys(id: string, f: typeof fetch = fetch): Promise<Contact> {
    const c = (await this.o.storage.loadContacts()).find((x) => x.id === id)
    if (!c) throw new Error('no such contact')
    const fetchedAt = Date.now()
    let next: Contact
    try {
      const res = await f(c.url, { credentials: 'omit' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json().catch(() => { throw new Error('not JSON') })
      next = { ...c, urlKeys: parseKeyList(json, fetchedAt), fetchedAt, fetchError: undefined }
    } catch (e) {
      next = { ...c, fetchedAt, fetchError: e instanceof Error ? e.message : String(e) }
    }
    await this.o.storage.saveContact(next)
    return next
  }

  /**
   * Chain `id`'s ChainAccess (the one its Aliases defers to): whether I'm an admin (`isAdmin`, or `admin()` on an older one),
   * its `admin()`, and that admin's Aliases name if listed (a KeyGroup such as `admins`). A chain with no ChainAccess yet
   * (a local one with no Aliases yet): `{ ok: true, admin: me }`, since its first install sets up ChainAccess with me as admin.
   * Cloud reads are signed (SignInNeeded while signed out).
   */
  async adminOf(id: string): Promise<AdminView> {
    const { me } = this.o
    const c = await this.record(id).catch((e) => { if (e instanceof Error && e.message === `no chain ${id}`) return undefined; throw e }) // a chain not in my list is read from the worker
    const local = c?.status === 'local' || c?.status === 'unfinished'
    const client = this.client(`Read ${c?.name ?? id}`)
    const aliases = local ? c.aliases : (await cloud(client.info(id))).aliases
    if (!aliases) return { ok: true, admin: me }
    // a cloud chain's: signed eth_calls through the worker, no state download
    const read = async <A>(fn: (f: Reader) => Promise<A>) => local ? this.onChain(c, fn) : fn(remote(client, id))
    return read(async (f) => {
      const access = await call<Address>(f, me, aliases, Aliases.abi as Abi, 'access')
      const admin = await call<Address>(f, me, access, ChainAccess.abi, 'admin')
      const ok = await call<boolean>(f, me, access, ChainAccess.abi, 'isAdmin', [me]).catch((e) => { if (absent(e)) return same(admin, me); throw e })
      const group = (await names(f, me, aliases)).find((a) => same(a.target, admin))?.name
      return { ok, admin, ...(group && { group }) }
    })
  }

  /** Why `v` refuses me: the copy for "can add here". */
  adminRefusal(v: AdminView, what = 'add'): string {
    return v.group ? `Only members of ${v.group} can ${what} here.` : `Only ${short(v.admin)} can ${what} here.`
  }

  /** Throw why I can't change access on chain `id` (adminRefusal's copy: "can change access here"). */
  private async refuse(id: string): Promise<never> {
    const v = await this.adminOf(id).catch(() => undefined) // unreadable: the plain copy
    throw new Error(v ? this.adminRefusal(v, 'change access') : 'Only an admin can change access here.')
  }

  /** Whether I may install on chain `id`: its ChainAccess says I'm an admin (never on an unfinished chain: it has no node to install on). */
  async canInstall(id: string): Promise<boolean> {
    if ((await this.record(id))?.status === 'unfinished') return false
    return (await this.adminOf(id)).ok
  }

  /** Refused unless I may install on chain `id`: never on an unfinished chain (no node yet), else as `admitted`. */
  private async mayInstall(id: string): Promise<void> {
    if ((await this.record(id))?.status === 'unfinished') throw new Error('This chain wasn’t created; retry its deploy first.')
    await this.admitted(id)
  }

  /** Refused with adminRefusal unless I'm an admin of chain `id`. */
  private async admitted(id: string): Promise<void> {
    const v = await this.adminOf(id)
    if (!v.ok) throw new Error(this.adminRefusal(v))
  }

  /**
   * Deploy `c` on chain `id` and name it in the chain's Aliases (`register(name, created, recipe, params, 0)`), after the
   * txs on `id` before it. Refused before signing: `bad name`, `adminRefusal`'s copy (an unfinished chain: `This chain wasn’t created; retry its deploy first.`), `name taken` (also `aliases` on a chain with no Aliases yet). A local chain's first install
   * also sets up its own ChainAccess and Aliases; the new dump is saved with `by: me`. A creation that lands with a
   * register that doesn't: `deployed but not named: <reason>`. `pre`: calls from me sent first, with the creation (simulated first).
   */
  async install(id: string, c: Install, pre: Call[] = []): Promise<ContractView> {
    if (!validName(c.name)) throw new Error('bad name')
    await this.unlock(`Install ${c.name} on ${id}`, id)
    await this.installable(id, c.name)
    const params = c.params ?? JSON.stringify(c.args, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    return this.serial(async () => {
      // again in the queue: an install queued before this one may have taken the name
      await this.installable(id, c.name)
      const r = await this.record(id)
      return r?.status === 'local' ? this.installLocal(r, c, params, pre) : this.installCloud(id, c, params, pre)
    }, id)
  }

  private async installable(id: string, name: string) {
    await this.mayInstall(id)
    if ((await this.contracts(id)).some((x) => x.name === name)) throw new Error('name taken')
    // a chain with no Aliases yet: its first install lists Aliases itself as `aliases`
    if (name === 'aliases' && !(await this.aliasesOf(id))) throw new Error('name taken')
  }

  /** Applied to the stored dump in one block (the set-up txs first, on the first install), then saved. */
  private installLocal(r: ChainRecord, c: Install, params: string, pre: Call[]): Promise<ContractView> {
    const { keys, me, wasm } = this.o
    return withNode(wasm, r.dump, async (n) => {
      for (const x of pre) await simulate(reader(n), me, x.to, encode(x), x.abi)
      const nonce = await nonceOf(n, me)
      const setup = setupLayout(me, nonce)
      const aliases = r.aliases ?? setup.aliases
      const first = r.aliases ? nonce : setup.next, at = first + pre.length
      const target = getContractAddress({ from: me, nonce: BigInt(at) })
      const txs = await (await keys.resolve(me, `Install ${c.name} on ${r.name}`)).withSigner(async (a) => [
        ...(r.aliases ? [] : await setupTxs(a, nonce, CHAIN_ID)),
        ...(await Promise.all(pre.map((x, i) => a.signTransaction({ ...TX, nonce: first + i, to: x.to, data: encode(x), gas: 10_000_000n })))),
        ...(await installTxs(a, at, c, aliases, target, params)),
      ])
      for (const t of txs) await n.request({ method: 'eth_sendRawTransaction', params: [t] })
      await n.mine()
      const ok = await Promise.all(txs.map((t) => succeeded(n, t)))
      const [created, listed] = ok.slice(-2)
      if (!ok.slice(0, -2).every(Boolean)) throw new Error('a setup tx reverted')
      if (!created) throw new Error(await why(reader(n), me, undefined, deployData(c)))
      await this.put({ ...(await this.stored(r.id)), by: me, aliases, dump: await n.dumpState() })
      if (!listed) throw new Error(`deployed but not named: ${await why(reader(n), me, aliases, registerData(c, target, params))}`)
      return { name: c.name, address: target, recipe: c.recipe, params, access: zeroAddress, meta: {} }
    })
  }

  /** The creation, then the register, each submitted and mined. */
  private async installCloud(id: string, c: Install, params: string, pre: Call[]): Promise<ContractView> {
    if (pre.length) await this.onChain(await this.record(id), async (f) => { for (const x of pre) await simulate(f, this.o.me, x.to, encode(x), x.abi) })
    const client = this.client(`Install ${c.name} on ${id}`)
    const [{ aliases }, nonce] = await Promise.all([cloud(client.info(id)), client.nonce(id)])
    const target = getContractAddress({ from: this.o.me, nonce: BigInt(nonce + pre.length) })
    const before = await Promise.all(pre.map((x, i) => client.account!.signTransaction({ ...TX, nonce: nonce + i, to: x.to, data: encode(x), gas: 10_000_000n })))
    const [create, register] = await installTxs(client.account!, nonce + pre.length, c, aliases, target, params)
    mined(await client.submit(id, [...before, create]))
    try { mined(await client.submit(id, [register])) } catch (e) { throw new Error(`deployed but not named: ${message(e)}`, { cause: e }) }
    return { name: c.name, address: target, recipe: c.recipe, params, access: zeroAddress, meta: {} }
  }

  /** Whether I may issue codes: root's issuers list has me and I can write root (issuing is a root tx); false when root refuses my read. */
  async isIssuer(): Promise<boolean> { return this.issuerOn(await this.rootInfo()) }

  /** Dispose root's local copy, if open. */
  async dispose(): Promise<void> {
    const f = this.rootF
    this.rootF = undefined
    await f?.then((x) => x.dispose(), () => {})
  }

  private async issuerOn(root: RootInfo): Promise<boolean> {
    try { return await this.onRoot((f) => isIssuerOn(f, root.onboarding, root.access, this.o.me)) } catch (e) {
      if (e instanceof FollowerRemoved || e instanceof SignInNeeded) return false
      throw e
    }
  }

  /** Issue a code on root (`code` omitted: 6 random digits), signed through wallet `signWith`; returns it as stored. */
  async issueCode(o: { code?: string; label: string; validFor: (typeof VALID_FOR)[number]['key']; uses: number }, signWith?: string): Promise<{ code: string }> {
    const code = normalizeCode(o.code ?? generateCode())
    if (!isValidCode(code)) throw new Error('bad code')
    const seconds = VALID_FOR.find((v) => v.key === o.validFor)?.seconds
    if (!seconds) throw new Error(`bad validFor ${o.validFor}`)
    await this.unlock(`Issue ${o.label}`)
    return { code: await this.issue((await this.rootInfo()).onboarding, code, o.label, seconds, o.uses, signWith) }
  }

  /** Every code on root with its grants, newest first. */
  async codes(): Promise<CodeView[]> {
    const { onboarding } = await this.rootInfo()
    return this.onRoot((f) => readCodes(f, onboarding, this.o.me))
  }

  /** Stop further redeems of a code (its grants stay valid), signed through wallet `signWith`. */
  async revokeCode(hash: Hex, signWith?: string): Promise<void> {
    await this.unlock('Revoke a code')
    const { onboarding } = await this.rootInfo()
    await this.act('root', 'Revoke a code', { to: onboarding, abi: Onboarding.abi, fn: 'revoke', args: [hash] }, undefined, signWith)
  }

  /** `code` issued on root as an Action signed by a key of root's `me` (Onboarding's issuers) through wallet `signWith`, sent from `me`. */
  private async issue(onboarding: Address, code: string, label: string, seconds: number, uses: number, signWith?: string): Promise<string> {
    const expiresAt = Math.floor(Date.now() / 1000) + seconds
    await this.act('root', `Issue ${label}`, { to: onboarding, abi: Onboarding.abi, fn: 'issue', args: [codeHash(code), label, BigInt(expiresAt), uses] }, undefined, signWith)
    return code
  }

  /**
   * `fn` after every tx on chain `id` (root by default) queued before it has settled. A chain's `fn` also holds its Web Lock
   * (`evmb-chain-<id>`), so another tab or Workspace on this storage doesn't save a dump read before this one's; `fn` re-reads
   * the stored record. Without Web Locks, this Workspace's queue only. Never nest serial(…, id) in one for the same id.
   */
  private serial<A>(fn: () => Promise<A>, id = 'root'): Promise<A> {
    const locks = id === 'root' ? undefined : globalThis.navigator?.locks
    const run = locks ? () => locks.request(`evmb-chain-${id}`, fn) as Promise<A> : fn
    const p = (this.queues.get(id) ?? Promise.resolve()).then(run, run)
    this.queues.set(id, p.catch(() => {}))
    return p
  }

  /** `fn` unless a deploy of `id` is already running (then `already deploying`, nothing sent). */
  private async once<A>(id: string, fn: () => Promise<A>): Promise<A> {
    if (this.deploying.has(id)) throw new Error('already deploying')
    this.deploying.add(id)
    try { return await fn() } finally { this.deploying.delete(id) }
  }

  /**
   * A client signing as `me`: each signature asks the key store, so no decrypted key outlives its scope here. It never
   * unlocks: while `me` isn't open each signature throws SignInNeeded (actions `unlock` first; a vault without `isOpen` unlocks as before).
   */
  private client(purpose: string): NodeClient {
    const { keys, me, workerUrl } = this.o
    const sign = async <A>(fn: (s: LocalAccount) => Promise<A>) => {
      if ((await keys.isOpen?.(me)) === false) throw new SignInNeeded()
      return (await keys.resolve(me, purpose)).withSigner(fn)
    }
    return new NodeClient(workerUrl, toAccount({
      address: me,
      signMessage: (a) => sign((s) => s.signMessage(a)),
      signTransaction: ((...a: Parameters<LocalAccount['signTransaction']>) => sign((s) => s.signTransaction(...a))) as LocalAccount['signTransaction'],
      signTypedData: ((a: Parameters<LocalAccount['signTypedData']>[0]) => sign((s) => s.signTypedData(a))) as LocalAccount['signTypedData'],
    }))
  }

  /** Unlock `me` for an action (its prompt, `purpose`), so its reads before signing don't stop with SignInNeeded; none for local chain `id` (its signing prompts). */
  private async unlock(purpose: string, id?: string): Promise<void> {
    if (id && (await this.record(id))?.status === 'local') return
    await (await this.o.keys.resolve(this.o.me, purpose)).withSigner(async () => {})
  }

  /** Root's Onboarding and ChainAccess addresses (one unsigned GET /health per call path). */
  private async rootInfo(): Promise<RootInfo> {
    const root = (await new NodeClient(this.o.workerUrl).health()).root
    if (!root?.onboarding) throw new Error(`${this.o.workerUrl} has no onboarding on its root chain`)
    return { onboarding: root.onboarding, access: root.access }
  }

  /**
   * `fn` on root's local copy, synced first; one read at a time. The copy is opened once (kept in the follower store under
   * "root"). Only a failed open, or a copy that stopped (removed, gone, mismatch), is dropped for the next call to reopen;
   * an error from `fn` (a revert) leaves it cached.
   */
  private onRoot<A>(fn: (f: Follower) => Promise<A>): Promise<A> {
    const run = async () => {
      const opened = (this.rootF ??= Follower.open(this.client('Read root'), 'root', this.o.wasm, { store: this.o.followerStore }))
      let f: Follower
      try { f = await opened } catch (e) {
        if (this.rootF === opened) this.rootF = undefined
        throw e
      }
      try { await f.sync() } catch (e) {
        if (f.status !== 'following' && this.rootF === opened) { this.rootF = undefined; void f.dispose() }
        throw e
      }
      return fn(f)
    }
    const p = this.rootReads.then(run, run)
    this.rootReads = p.catch(() => {})
    return p
  }

  /** Send `fns(a)` to chain `id`'s ChainAccess in one submit, after the txs on `id` before it: a local chain's into its dump (as `calls`), a cloud chain's to the worker. */
  private async accessTxs(id: string, purpose: string, fns: ('addReader' | 'addWriter' | 'removeWriter' | 'removeReader')[], a: Address): Promise<void> {
    const c = await this.record(id).catch(() => undefined)
    if (c?.status === 'local') {
      const access = await this.accessAt(c, id)
      if (!access) throw new Error('This chain has no access list yet. Install a contract first.')
      return this.calls(id, purpose, fns.map((fn) => ({ to: access, abi: ChainAccess.abi, fn, args: [a] })))
    }
    return this.serial(async () => {
      const client = this.client(purpose)
      const [{ access }, nonce] = await Promise.all([client.info(id), client.nonce(id)])
      const txs: Hex[] = []
      for (const [i, fn] of fns.entries()) txs.push(await accessTx(client.account!, nonce + i, access, fn, a))
      mined(await client.submit(id, txs))
    }, id)
  }

  /** Chain `id`'s ChainAccess: a local (or unfinished) chain's from its Aliases `access()` (none before its first install), a cloud chain's as the worker reports it. */
  private async accessAt(c: ChainRecord | undefined, id: string): Promise<Address | undefined> {
    if (c?.status !== 'local' && c?.status !== 'unfinished') return (await cloud(this.client(`Read ${id}`).info(id))).access
    const aliases = c.aliases
    return aliases && this.onChain(c, (f) => call<Address>(f, this.o.me, aliases, Aliases.abi as Abi, 'access'))
  }

  /** Chain `id`'s Aliases: a local (or unfinished) chain's from its record (none before its first install), a cloud chain's as the worker reports it. */
  private async aliasesOf(id: string): Promise<Address | undefined> {
    const c = await this.record(id)
    return c?.status === 'local' || c?.status === 'unfinished' ? c.aliases : (await cloud(this.client(`Read ${id}`).info(id))).aliases
  }

  /**
   * The index a KeyGroup on chain `id` reports to: its Aliases; on a local chain with none yet, where its first install puts them
   * (as installLocal). An Aliases from before plan 50 keeps no index (its `joined` would revert the deploy): zero, not indexed.
   */
  private async indexOf(id: string): Promise<Address> {
    const c = await this.record(id)
    const aliases = await this.aliasesOf(id)
    if (aliases) {
      const indexed = await this.onChain(c, (f) => call<Address[]>(f, this.o.me, aliases, Aliases.abi as Abi, 'groupsOf', [zeroAddress]))
        .then(() => true, (e) => { if (absent(e)) return false; throw e })
      return indexed ? aliases : zeroAddress
    }
    return withNode(this.o.wasm, c!.dump, async (n) => setupLayout(this.o.me, await nonceOf(n, this.o.me)).aliases)
  }

  private isMe(a: string) { return same(a, this.o.me) }

  /** A shared record my key hasn't added. */
  private othersShared(c: ChainRecord): boolean { return c.status === 'shared' && !c.sharedBy?.some((a) => this.isMe(a)) }

  /** `id` as stored, else as held, else none (whoever it belongs to). */
  private async latest(id: string): Promise<ChainRecord | undefined> {
    return (await this.o.storage.load()).find((c) => c.id === id) ?? this.records.get(id)
  }

  /** `id` in my list (another key's shared record counts as absent). */
  private get(id: string): ChainRecord {
    const c = this.records.get(id)
    if (!c || this.othersShared(c)) throw new Error(`no chain ${id}`)
    return c
  }

  /**
   * `id` as stored (else as held): another Workspace on this storage (one left from before a key switch) may have saved it since.
   * ponytail: loads every record (dumps included) for one; add a get(id) to WorkspaceStorage if that shows up
   */
  private async stored(id: string): Promise<ChainRecord> {
    const c = (await this.o.storage.load()).find((c) => c.id === id) ?? this.get(id)
    if (this.othersShared(c)) throw new Error(`no chain ${id}`)
    return c
  }

  /**
   * Every log `address` emitted on cloud chain `id`, oldest first, from its blocks after genesis.
   * ponytail: pages through every block per call; ask the worker for logs by address if chains get long
   */
  private async cloudLogs(id: string, address: Address): Promise<Log[]> {
    const client = this.client(`Read events on ${id}`)
    const logs: Log[] = []
    for (let after = 0; ;) {
      const { head, blocks } = await cloud(client.blocks(id, after))
      for (const b of blocks) for (const r of b.receipts as { logs: Log[] }[]) logs.push(...r.logs.filter((l) => same(l.address, address)))
      if (!blocks.length || (after = blocks.at(-1)!.header.number) >= head.number) return logs
    }
  }

  /** `id`'s record as stored; none for root (root's reads go to its local copy). */
  private record(id: string): Promise<ChainRecord | undefined> {
    return id === 'root' ? Promise.resolve(undefined) : this.stored(id)
  }

  /** `fn` on a chain's state: root's local copy (no record), a local chain's dump, else a fresh copy from the cloud. */
  private async onChain<A>(c: ChainRecord | undefined, fn: (f: Reader) => Promise<A>): Promise<A> {
    if (!c) return this.onRoot(fn)
    // an unfinished chain's: its dump as sent
    if (c.status === 'local' || c.status === 'unfinished') return withNode(this.o.wasm, c.dump, (n) => fn(reader(n)))
    if (c.status !== 'deployed' && c.status !== 'shared') throw new Error(`chain ${c.id} is ${c.status}, not deployed`)
    // ponytail: a fresh copy from the cloud per call (no follower store: a live follow() may hold the stored one); keep one per chain, like root's, if this gets busy
    const f = await cloud(Follower.open(this.client(`Read ${c.name}`), c.id, this.o.wasm))
    try { return await fn(f) } finally { await f.dispose() }
  }

  private async put(c: ChainRecord): Promise<ChainRecord> {
    await this.o.storage.save(c)
    this.records.set(c.id, c)
    this.changed()
    return c
  }

  private changed() { for (const fn of this.listeners) fn() }

  /**
   * POST /chains with the chain's dump and its own Aliases (the worker serves it through them and their ChainAccess), plus
   * a redeem of `code` if given, signed by my key.
   * After the txs on the chain before it (an install queued first is in the dump sent).
   */
  private send(id: string, redeem?: { code: string; onboarding: Address }): Promise<ChainRecord> {
    return this.serial(async () => {
      const c = await this.stored(id)
      // another tab may have deployed it while this one waited for the lock
      if (c.status !== 'local' && c.status !== 'unfinished') throw new Error(`chain ${id} is ${c.status}, not local`)
      // a redeem is a root tx: its nonce read and its mining (in the create) wait for the root txs before it
      return redeem ? this.serial(() => this.create(c, redeem)) : this.create(c)
    }, id)
  }

  private async create(c: ChainRecord, onRoot?: { code: string; onboarding: Address }): Promise<ChainRecord> {
    const code = onRoot?.code
    const { keys, me, workerUrl } = this.o
    const dump = c.dump!
    let sent = false
    const { error: _, ...base } = { ...c, by: me }
    // the name and description as they are by then (a rename may have landed while this ran)
    const rest = async () => { const { name, desc } = await this.stored(c.id); return { ...base, name, desc } }
    try {
      const r = await (await keys.resolve(me, `Deploy ${c.name}`)).withSigner(async (account) => {
        const client = new NodeClient(workerUrl, account)
        let redeem
        if (onRoot) redeem = await redeemTx(account, await client.nonce('root'), onRoot.onboarding, onRoot.code, c.id)
        sent = true
        try {
          return await client.createChain({ chainId: c.id, dump, aliases: c.aliases!, redeem })
        } catch (e) {
          // a retry finding the chain: an earlier attempt landed
          if (code || !(e instanceof NodeError && e.status === 409)) throw e
          return client.state(c.id)
        }
      })
      // a deployed chain's Aliases is read from the worker
      const { aliases: _a, ...done } = await rest()
      return await this.put({ ...done, status: 'deployed', dump: r.dump, deployedAt: Date.now() })
    } catch (e) {
      const reason = message(e)
      // a 5xx (a 502: not created after the grant was recorded; else the worker failed, maybe after) or no reply: the grant may exist
      if (sent && (e instanceof NodeError ? e.status >= 500 : true)) await this.put({ ...(await rest()), status: 'unfinished', error: reason })
      // a retry's 403 (no grant: the first attempt never reached the worker) puts it back to local, so it can be deployed again;
      // retryDeploy's `admitted` already found me an admin, and `by` decides nothing. Cost: another admin's 403 resets a chain
      // whose grant was the deployer's, who then needs a fresh code
      else if (!code && e instanceof NodeError && e.status === 403 && e.error === NOT_ALLOWED) await this.put({ ...(await rest()), status: 'local' })
      throw new Error(reason, { cause: e })
    }
  }
}
