// The app layer, UI-free: this device's chains (local webevm chains kept as dumps), deploying one with an
// onboarding code (or vouched for), retrying an unfinished deploy, following a deployed one, and root's codes.
import { toAccount } from 'viem/accounts'
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, zeroAddress, type Abi, type Address, type Hex, type LocalAccount } from 'viem'
import { createNode, type SerializedState, type SlimNode } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import type { KeyStore } from '@evmb/keys'
import { Aliases, Onboarding } from '@evmb/contracts'
import { CHAIN_ID_RE, Follower, FollowerRemoved, NodeClient, NodeError, accessTx, codeHash, issueTx, liveSync, mined, redeemTx, revokeTx, setupTxs, type FollowerStore, type LiveState, type NodeConfig } from '@evmb/node'
import { VALID_FOR, VOUCH_SECONDS, generateCode, isValidCode, normalizeCode } from './codes'
import { call, isIssuerOn, readCodes, simulate, type CodeView, type Reader } from './onboarding'
import { validName } from './recipes'
import type { ChainRecord, WorkspaceStorage } from './storage'

export type CodeSource = { code: string } | { vouch: true }
type RootInfo = { onboarding: Address; access: Address }
export type Role = 'admin' | 'writer' | 'reader'
export type AccessView = { admin: Address; members: { address: Address; role: 'writer' | 'reader' }[]; me: Role }
export type ContractView = { name: string; address: Address; recipe: string; params: string; access: Address }
/** A contract to install: `args` are its constructor's; `recipe` as recipes.ts formats it. */
export type Install = { name: string; abi: Abi; bytecode: Hex; args: unknown[]; recipe: string }
type Alias = { name: string; target: Address; recipe: string; params: string; access: Address }
type Options = {
  workerUrl: string; keys: KeyStore; me: Address; storage: WorkspaceStorage; wasm: NodeConfig['wasm']
  /** where followers keep their copies (keyed by chain id); none: each follower boots from the cloud */
  followerStore?: FollowerStore
}

const CHAIN_ID = 31337
const NOT_ALLOWED = 'not allowed to create this chain'
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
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
/** A local node read as a Follower is. */
const reader = (n: SlimNode): Reader => ({ read: (fn) => fn(n) })
const message = (e: unknown) => (e instanceof NodeError ? e.error : e instanceof Error ? e.message : String(e))

const deployData = (c: Install) => encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args: c.args } as never)
const registerData = (c: Install, target: Address, params: string) =>
  encodeFunctionData({ abi: Aliases.abi, functionName: 'register', args: [c.name, target, c.recipe, params, zeroAddress] })
const TX = { type: 'eip1559', chainId: CHAIN_ID, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n } as const
/** `c`'s creation at `nonce` and its register in `aliases` at `nonce + 1` (`target`: where the creation lands). */
const installTxs = (a: LocalAccount, nonce: number, c: Install, aliases: Address, target: Address, params: string) => Promise.all([
  a.signTransaction({ ...TX, nonce, data: deployData(c), gas: 10_000_000n }),
  a.signTransaction({ ...TX, nonce: nonce + 1, to: aliases, data: registerData(c, target, params), gas: 1_000_000n }),
])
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

  private constructor(private o: Options, records: ChainRecord[]) {
    this.records = new Map(records.map((c) => [c.id, c]))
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

  async createChain(name: string, desc: string): Promise<ChainRecord> {
    const dump = await withNode(this.o.wasm, undefined, (n) => n.dumpState())
    return this.put({ id: crypto.randomUUID(), name, desc, createdAt: Date.now(), status: 'local', dump })
  }

  /** Rename a chain: metadata on this device only (no network call). */
  async renameChain(id: string, name: string, desc: string): Promise<ChainRecord> {
    return this.put({ ...(await this.stored(id)), name, desc })
  }

  /** Whether `c` was deployed by another key than `me` (records without `by` count as mine). */
  byOther(c: ChainRecord): boolean { return !!c.by && c.by.toLowerCase() !== this.o.me.toLowerCase() }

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
      const c = this.get(id)
      if (c.status !== 'local') throw new Error(`chain ${id} is ${c.status}, not local`)
      const root = await this.rootInfo()
      if (code) return this.send(c, { code, onboarding: root.onboarding })
      if (!(await this.issuerOn(root))) throw new Error('Only issuers can vouch')
      return this.send(c, { code: await this.issue(root.onboarding, generateCode(), `Vouch: ${c.name}`, VOUCH_SECONDS, 1), onboarding: root.onboarding })
    })
  }

  /** Resend an unfinished deploy without the redeem (the grant may exist from the first attempt). */
  retryDeploy(id: string): Promise<ChainRecord> {
    return this.once(id, async () => {
      const c = this.get(id)
      if (c.status !== 'unfinished') throw new Error(`chain ${id} is ${c.status}, not unfinished`)
      // its grant is the deployer's: a retry by another key would be refused, and must not reset the record
      if (this.byOther(c)) throw new Error(`deployed by ${short(c.by!)}; switch to that key to retry`)
      return this.send(c)
    })
  }

  /** A Follower of a deployed or shared chain, signing as `me`; the caller syncs (e.g. liveSync) and disposes it. */
  async follower(id: string): Promise<Follower> {
    const c = this.get(id)
    if (c.status !== 'deployed' && c.status !== 'shared') throw new Error(`chain ${id} is ${c.status}, not deployed`)
    return Follower.open(this.client(`Follow ${c.name}`), id, this.o.wasm, { store: this.o.followerStore })
  }

  /** Keep a deployed or shared chain's follower live (liveSync) until the returned stop; an open that fails reports `down`. */
  follow(id: string, onState?: (s: LiveState) => void): () => void {
    let stopped = false, stopLive: (() => void) | undefined, f: Follower | undefined
    // ponytail: a failed open isn't retried; reopen by calling follow again
    this.follower(id).then((fl) => {
      if (stopped) return void fl.dispose()
      f = fl
      stopLive = liveSync(fl, () => this.client(`Follow ${this.get(id).name}`).subscribeUrl(id), { onState })
    }, () => { if (!stopped) onState?.('down') })
    return () => { stopped = true; stopLive?.(); void f?.dispose() }
  }

  /** Who may use cloud chain `id` (a read, for any reader): its admin, every other member once with its highest role, and my role (`reader` when only readOpen lets me read). */
  async access(id: string): Promise<AccessView> {
    const v = await cloud(this.client(`Read access to ${id}`).nodes(id))
    const members = v.members.flatMap((m) => (m.role === 'admin' ? [] : [{ address: m.address, role: m.role }]))
    return { admin: v.admin, members, me: this.isMe(v.admin) ? 'admin' : (members.find((m) => this.isMe(m.address))?.role ?? 'reader') }
  }

  /** Let the address `raw` read or write chain `id` (refused before signing: bad address, already a reader / writer / the admin). */
  async grant(id: string, raw: string, role: 'read' | 'write'): Promise<void> {
    const a = address(raw)
    const v = await this.access(id)
    if (same(a, v.admin)) throw new Error('already the admin')
    const was = v.members.find((m) => same(m.address, a))?.role
    if (was === 'writer') throw new Error('already a writer')
    if (was === 'reader' && role === 'read') throw new Error('already a reader')
    if (v.me !== 'admin') throw new Error('admin only') // refused before signing; the contract would revert it too
    await this.accessTxs(id, `Give ${short(a)} ${role} access`, [role === 'read' ? 'addReader' : 'addWriter'], a)
  }

  /** Take every role from the address `raw` on chain `id` (writer, then reader), so it can't read; never the admin or me. */
  async revoke(id: string, raw: string): Promise<void> {
    const a = address(raw)
    const v = await this.access(id)
    if (same(a, v.admin)) throw new Error('can’t remove the admin')
    if (this.isMe(a)) throw new Error('can’t remove yourself')
    if (v.me !== 'admin') throw new Error('admin only')
    await this.accessTxs(id, `Remove ${short(a)}`, ['removeWriter', 'removeReader'], a)
  }

  /** Chain `id`'s contracts (its Aliases entries): root's from its local copy, a local chain's from its dump ([] before its first install); [] for an unfinished chain. */
  async contracts(id: string): Promise<ContractView[]> {
    const read = async (f: Reader, aliases: Address) => (await call<Alias[]>(f, this.o.me, aliases, Aliases.abi as Abi, 'all'))
      .map(({ name, target, recipe, params, access }) => ({ name, address: target, recipe, params, access }))
    const client = this.client(`Read contracts of ${id}`)
    if (id === 'root') { const { aliases } = await cloud(client.info('root')); return this.onRoot((f) => read(f, aliases)) }
    const c = await this.stored(id)
    if (c.status === 'local') return c.aliases ? withNode(this.o.wasm, c.dump, (n) => read(reader(n), c.aliases!)) : []
    if (c.status !== 'deployed' && c.status !== 'shared') return []
    const { aliases } = await cloud(client.info(id))
    // ponytail: a fresh copy from the cloud per call (no follower store: a live follow() may hold the stored one); keep one per chain, like root's, if this gets busy
    const f = await Follower.open(client, id, this.o.wasm)
    try { return await read(f, aliases) } finally { await f.dispose() }
  }

  /** Whether I may install on chain `id`: a local chain no other key has installed on or deployed; a cloud chain whose admin I am. */
  async canInstall(id: string): Promise<boolean> {
    const c = id === 'root' ? undefined : await this.stored(id)
    if (c?.status === 'local') return !this.byOther(c)
    if (c?.status === 'unfinished') return false
    return (await this.access(id)).me === 'admin'
  }

  /**
   * Deploy `c` on chain `id` and name it in the chain's Aliases (`register(name, created, recipe, params, 0)`), after the
   * txs on `id` before it. Refused before signing: `bad name`, `admin only`, `name taken`. A local chain's first install
   * also sets up its own ChainAccess and Aliases; the new dump is saved with `by: me`. A creation that lands with a
   * register that doesn't: `deployed but not named: <reason>`.
   */
  async install(id: string, c: Install): Promise<ContractView> {
    if (!validName(c.name)) throw new Error('bad name')
    await this.installable(id, c.name)
    const params = JSON.stringify(c.args, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    return this.serial(async () => {
      // again in the queue: an install queued before this one may have taken the name
      await this.installable(id, c.name)
      const r = id === 'root' ? undefined : await this.stored(id)
      return r?.status === 'local' ? this.installLocal(r, c, params) : this.installCloud(id, c, params)
    }, id)
  }

  private async installable(id: string, name: string) {
    if (!(await this.canInstall(id))) throw new Error('admin only')
    if ((await this.contracts(id)).some((x) => x.name === name)) throw new Error('name taken')
  }

  /** Applied to the stored dump in one block (the set-up pair first, on the first install), then saved. */
  private installLocal(r: ChainRecord, c: Install, params: string): Promise<ContractView> {
    const { keys, me, wasm } = this.o
    return withNode(wasm, r.dump, async (n) => {
      const nonce = Number(BigInt(await n.request({ method: 'eth_getTransactionCount', params: [me, 'latest'] }) as string))
      const aliases = r.aliases ?? getContractAddress({ from: me, nonce: BigInt(nonce + 1) })
      const at = nonce + (r.aliases ? 0 : 2)
      const target = getContractAddress({ from: me, nonce: BigInt(at) })
      const txs = await (await keys.resolve(me, `Install ${c.name} on ${r.name}`)).withSigner(async (a) =>
        [...(r.aliases ? [] : await setupTxs(a, nonce, CHAIN_ID)), ...(await installTxs(a, at, c, aliases, target, params))])
      for (const t of txs) await n.request({ method: 'eth_sendRawTransaction', params: [t] })
      await n.mine()
      const ok = await Promise.all(txs.map(async (t) => Number((await n.request({ method: 'eth_getTransactionReceipt', params: [keccak256(t)] }) as { status: string }).status) === 1))
      const [created, named] = ok.slice(-2)
      if (ok.length > 2 && !(ok[0] && ok[1])) throw new Error('a setup tx reverted')
      if (!created) throw new Error(await why(reader(n), me, undefined, deployData(c)))
      await this.put({ ...(await this.stored(r.id)), by: me, aliases, dump: await n.dumpState() })
      if (!named) throw new Error(`deployed but not named: ${await why(reader(n), me, aliases, registerData(c, target, params))}`)
      return { name: c.name, address: target, recipe: c.recipe, params, access: zeroAddress }
    })
  }

  /** The creation, then the register, each submitted and mined. */
  private async installCloud(id: string, c: Install, params: string): Promise<ContractView> {
    const client = this.client(`Install ${c.name} on ${id}`)
    const [{ aliases }, nonce] = await Promise.all([cloud(client.info(id)), client.nonce(id)])
    const target = getContractAddress({ from: this.o.me, nonce: BigInt(nonce) })
    const [create, register] = await installTxs(client.account!, nonce, c, aliases, target, params)
    mined(await client.submit(id, [create]))
    try { mined(await client.submit(id, [register])) } catch (e) { throw new Error(`deployed but not named: ${message(e)}`, { cause: e }) }
    return { name: c.name, address: target, recipe: c.recipe, params, access: zeroAddress }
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
      if (e instanceof FollowerRemoved) return false
      throw e
    }
  }

  /** Issue a code on root (`code` omitted: 6 random digits); returns it as stored. */
  async issueCode(o: { code?: string; label: string; validFor: (typeof VALID_FOR)[number]['key']; uses: number }): Promise<{ code: string }> {
    const code = normalizeCode(o.code ?? generateCode())
    if (!isValidCode(code)) throw new Error('bad code')
    const seconds = VALID_FOR.find((v) => v.key === o.validFor)?.seconds
    if (!seconds) throw new Error(`bad validFor ${o.validFor}`)
    return { code: await this.issue((await this.rootInfo()).onboarding, code, o.label, seconds, o.uses) }
  }

  /** Every code on root with its grants, newest first. */
  async codes(): Promise<CodeView[]> {
    const { onboarding } = await this.rootInfo()
    return this.onRoot((f) => readCodes(f, onboarding, this.o.me))
  }

  /** Stop further redeems of a code (its grants stay valid). */
  async revokeCode(hash: Hex): Promise<void> {
    const { onboarding } = await this.rootInfo()
    await this.rootTx('Revoke a code', onboarding, encodeFunctionData({ abi: Onboarding.abi, functionName: 'revoke', args: [hash] }), (a, n) => revokeTx(a, n, onboarding, hash))
  }

  private async issue(onboarding: Address, code: string, label: string, seconds: number, uses: number): Promise<string> {
    const expiresAt = Math.floor(Date.now() / 1000) + seconds
    const data = encodeFunctionData({ abi: Onboarding.abi, functionName: 'issue', args: [codeHash(code), label, BigInt(expiresAt), uses] })
    await this.rootTx(`Issue ${label}`, onboarding, data, (a, n) => issueTx(a, n, onboarding, code, label, expiresAt, uses))
    return code
  }

  /** `fn` after every tx on chain `id` (root by default) queued before it has settled. */
  private serial<A>(fn: () => Promise<A>, id = 'root'): Promise<A> {
    const p = (this.queues.get(id) ?? Promise.resolve()).then(fn, fn)
    this.queues.set(id, p.catch(() => {}))
    return p
  }

  /** `fn` unless a deploy of `id` is already running (then `already deploying`, nothing sent). */
  private async once<A>(id: string, fn: () => Promise<A>): Promise<A> {
    if (this.deploying.has(id)) throw new Error('already deploying')
    this.deploying.add(id)
    try { return await fn() } finally { this.deploying.delete(id) }
  }

  /** A client signing as `me`: each signature asks the key store, so no decrypted key outlives its scope here. */
  private client(purpose: string): NodeClient {
    const { keys, me, workerUrl } = this.o
    const sign = async <A>(fn: (s: LocalAccount) => Promise<A>) => (await keys.resolve(me, purpose)).withSigner(fn)
    return new NodeClient(workerUrl, toAccount({
      address: me,
      signMessage: (a) => sign((s) => s.signMessage(a)),
      signTransaction: ((...a: Parameters<LocalAccount['signTransaction']>) => sign((s) => s.signTransaction(...a))) as LocalAccount['signTransaction'],
      signTypedData: ((a: Parameters<LocalAccount['signTypedData']>[0]) => sign((s) => s.signTypedData(a))) as LocalAccount['signTypedData'],
    }))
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

  /** Send one Onboarding tx to root, after the ones before it: simulated first where I can read root (its revert reason thrown), else the worker decides. */
  private rootTx(purpose: string, onboarding: Address, data: Hex, tx: (a: LocalAccount, nonce: number) => Promise<Hex>): Promise<void> {
    return this.serial(async () => {
      await this.onRoot((f) => simulate(f, this.o.me, onboarding, data)).catch((e) => { if (!(e instanceof FollowerRemoved)) throw e })
      const client = this.client(purpose)
      mined(await client.submit('root', [await tx(client.account!, await client.nonce('root'))]))
    })
  }

  /** Send `fns(a)` to chain `id`'s ChainAccess in one submit, after the txs on `id` before it. */
  private accessTxs(id: string, purpose: string, fns: ('addReader' | 'addWriter' | 'removeWriter' | 'removeReader')[], a: Address): Promise<void> {
    return this.serial(async () => {
      const client = this.client(purpose)
      const [{ access }, nonce] = await Promise.all([client.info(id), client.nonce(id)])
      const txs: Hex[] = []
      for (const [i, fn] of fns.entries()) txs.push(await accessTx(client.account!, nonce + i, access, fn, a))
      mined(await client.submit(id, txs))
    }, id)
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

  private async put(c: ChainRecord): Promise<ChainRecord> {
    await this.o.storage.save(c)
    this.records.set(c.id, c)
    this.changed()
    return c
  }

  private changed() { for (const fn of this.listeners) fn() }

  /** POST /chains with the chain's dump and set-up txs, plus a redeem of `code` if given; all signed in one key scope. */
  private send(c: ChainRecord, redeem?: { code: string; onboarding: Address }): Promise<ChainRecord> {
    // a redeem is a root tx: its nonce read and its mining (in the create) wait for the root txs before it
    return redeem ? this.serial(() => this.create(c, redeem)) : this.create(c)
  }

  private async create(c: ChainRecord, onRoot?: { code: string; onboarding: Address }): Promise<ChainRecord> {
    const code = onRoot?.code
    const { keys, me, workerUrl, wasm } = this.o
    const dump = c.dump!
    const nonce = await withNode(wasm, dump, async (n) => Number(BigInt(await n.request({ method: 'eth_getTransactionCount', params: [me, 'latest'] }) as string)))
    let sent = false
    const { error: _, ...base } = { ...c, by: me }
    // the name and description as they are by then (a rename may have landed while this ran)
    const rest = async () => { const { name, desc } = await this.stored(c.id); return { ...base, name, desc } }
    try {
      const r = await (await keys.resolve(me, `Deploy ${c.name}`)).withSigner(async (account) => {
        const client = new NodeClient(workerUrl, account)
        const setup = await setupTxs(account, nonce, CHAIN_ID)
        let redeem
        if (onRoot) redeem = await redeemTx(account, await client.nonce('root'), onRoot.onboarding, onRoot.code, c.id)
        sent = true
        try {
          return await client.createChain({ chainId: c.id, dump, setup, redeem })
        } catch (e) {
          // a retry finding the chain: an earlier attempt landed
          if (!code && e instanceof NodeError && e.status === 409) return client.state(c.id)
          throw e
        }
      })
      return await this.put({ ...(await rest()), status: 'deployed', dump: r.dump, deployedAt: Date.now() })
    } catch (e) {
      const reason = message(e)
      // a 5xx (a 502: not created after the grant was recorded; else the worker failed, maybe after) or no reply: the grant may exist
      if (sent && (e instanceof NodeError ? e.status >= 500 : true)) await this.put({ ...(await rest()), status: 'unfinished', error: reason })
      else if (!code && !this.byOther(c) && e instanceof NodeError && e.status === 403 && e.error === NOT_ALLOWED) await this.put({ ...(await rest()), status: 'local' })
      throw new Error(reason, { cause: e })
    }
  }
}
