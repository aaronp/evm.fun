// One chain's logic, independent of Durable Objects: create from a dump + set-up block, submit, redeem codes, info.
import { decodeErrorResult, decodeFunctionData, decodeFunctionResult, encodeFunctionData, getAbiItem, getAddress, isHex, keccak256, parseEventLogs, parseTransaction, recoverTransactionAddress, toFunctionSelector, toHex, type Abi, type Address, type Hex } from 'viem'
import type { SerializedState } from 'webevm'
import { Aliases, ChainAccess, KeyGroup, Onboarding } from '@evmb/contracts'
import type { Sql } from './sql'
import { chainAcl, type ACL } from './acl'
import { ChainStore, type SerializedBlock } from './store'
import { ChainNode, NodeFault, type NodeConfig } from './node'
import { ApiError } from './api'
import { codeHash, GRANT_CREATE_CHAIN, GRANT_DEPLOY, GRANT_READER, GRANT_WRITER, type BlockRecord, type BlockSummary, type CodeRecord, type Member, type NodesView, type RemoteChainInfo, type SubmitResult, type TxResult } from './client'

export class ServiceError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const BAD_CODE = 'bad, used or expired code'
/** An idle device's cursor is rewritten at most this often (seconds). */
const CURSOR_REFRESH_S = 60
/** Most blocks one `blocks()` call returns. */
const MAX_BLOCKS = 100
/** The receipt fields a submit reads back (webevm's SerializedReceipt, as stored). */
type StoredReceipt = { transactionHash: string; status: 0 | 1 }
/** A `blocks()` page stops before the block that would pass this many stored bytes (always one block), well under the 32 MiB RPC limit. */
const MAX_PAGE_BYTES = 8 * 1024 * 1024
const summary = (h: SerializedBlock): BlockSummary => ({ number: h.number, hash: h.hash, stateRoot: h.stateRoot })
const sender = (raw: Hex) => recoverTransactionAddress({ serializedTransaction: raw as never }).then((a) => a.toLowerCase())
const meta = (sql: Sql, k: string) => sql.exec('SELECT v FROM meta WHERE k = ?', k)[0]?.v as Address | undefined
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Creates in progress, so a second concurrent create on the same sql is refused before it awaits anything. */
const creating = new WeakSet<Sql>()

function initTables(sql: Sql) {
  new ChainStore(sql) // creates its tables, incl. meta
  sql.exec('CREATE TABLE IF NOT EXISTS redeems (hash TEXT, by TEXT, chainId TEXT, at INTEGER)')
  sql.exec('CREATE TABLE IF NOT EXISTS cursors (address TEXT PRIMARY KEY, name TEXT, block INTEGER NOT NULL, seenAt INTEGER NOT NULL)')
}

/** Drop every row, so a refused create leaves no chain behind and a retry starts clean. */
function wipe(sql: Sql) {
  sql.tx(() => { for (const t of ['meta', 'accounts', 'code', 'storage', 'blocks', 'txs', 'redeems', 'cursors']) sql.exec(`DELETE FROM ${t}`) })
}

/** The stateless set-up checks (exactly two contract creations sent by `signer`); the root runs them before spending a code. */
export async function checkSetup(signer: string, setup: unknown): Promise<void> {
  if (!Array.isArray(setup) || setup.length !== 2) throw new ServiceError(400, 'setup must be exactly two txs')
  try {
    for (const raw of setup as Hex[]) {
      if (parseTransaction(raw).to) throw new ServiceError(400, 'setup txs must be contract creations')
      if ((await sender(raw)) !== signer.toLowerCase()) throw new ServiceError(403, 'setup txs must be sent by the request signer')
    }
  } catch (e) {
    throw e instanceof ServiceError ? e : new ServiceError(400, `bad setup tx: ${msg(e)}`)
  }
}

const ACT = toFunctionSelector(getAbiItem({ abi: KeyGroup.abi, name: 'act' }))
/** The target of a plain zero-value call (has `to`, no authorizationList) to `act(...)`; admitted only if that target is a SignedActions (see #submit). */
const actTarget = (raw: Hex): Address | undefined => { try { const t = parseTransaction(raw); return t.to && !('authorizationList' in t) && !t.value && t.data?.startsWith(ACT) ? t.to : undefined } catch { return undefined } }
/** A contract creation (no `to`); anything unparseable is left to the node to refuse. */
const isCreation = (raw: Hex) => { try { return !parseTransaction(raw).to } catch { return false } }

export class ChainService {
  #writes: Promise<unknown> = Promise.resolve()

  private constructor(private sql: Sql, private store: ChainStore, private node: ChainNode, readonly chainId: string, readonly access: Address, readonly aliases: Address) {}

  /** The stored chain, booted; null if this sql holds no (fully created) chain. */
  static async open(sql: Sql, wasm: NodeConfig['wasm'], opts: { chainId: string }): Promise<ChainService | null> {
    initTables(sql)
    const [access, aliases] = [meta(sql, 'access'), meta(sql, 'aliases')]
    if (!access || !aliases) return null
    const id = meta(sql, 'id')
    if (id && id !== opts.chainId) throw new Error(`this sql holds chain ${id}, not ${opts.chainId}`)
    const store = new ChainStore(sql)
    return new ChainService(sql, store, await ChainNode.boot(store, { wasm }), opts.chainId, access, aliases)
  }

  /** Load `dump`, mine the two set-up txs (ChainAccess, Aliases) as one block; refuse unless they are what they claim. */
  static async create(sql: Sql, wasm: NodeConfig['wasm'], opts: { chainId: string; signer: string; dump: SerializedState; setup: [Hex, Hex]; timestamp: number }): Promise<ChainService> {
    initTables(sql)
    if (meta(sql, 'access') || creating.has(sql)) throw new ServiceError(409, 'chain already exists')
    creating.add(sql)
    try {
      return await ChainService.#create(sql, wasm, opts)
    } finally {
      creating.delete(sql)
    }
  }

  static async #create(sql: Sql, wasm: NodeConfig['wasm'], opts: { chainId: string; signer: string; dump: SerializedState; setup: [Hex, Hex]; timestamp: number }): Promise<ChainService> {
    const signer = opts.signer.toLowerCase()
    const setup = opts.setup as Hex[]
    await checkSetup(signer, setup)

    wipe(sql) // a half-created chain from an earlier crash
    const store = new ChainStore(sql)
    let node: ChainNode | undefined
    try {
      node = await ChainNode.create(store, opts.dump, { wasm })
      const { block: blk, results } = await node.apply(opts.timestamp, setup).catch((e) => { throw new ServiceError(e instanceof NodeFault ? 503 : 400, `setup block rejected: ${msg(e)}`) })
      const no = results.flatMap((r) => (r.ok ? [] : [r.error]))[0]
      if (no !== undefined || !blk) throw new ServiceError(400, `setup block rejected: ${no}`)
      const receipts = blk.receipts as { status: number; contractAddress: Address }[]
      if (receipts.some((r) => r.status !== 1)) throw new ServiceError(400, 'a setup tx reverted')
      const [access, aliases] = receipts.map((r) => getAddress(r.contractAddress)) as [Address, Address]
      const admin = await node.read((n) => ethCall(n, access, ChainAccess.abi, 'admin')).catch(() => null)
      if (String(admin).toLowerCase() !== signer) throw new ServiceError(403, 'ChainAccess.admin() is not the request signer')
      sql.tx(() => {
        sql.exec("INSERT INTO meta VALUES ('access', ?)", access)
        sql.exec("INSERT INTO meta VALUES ('aliases', ?)", aliases)
        sql.exec("INSERT INTO meta VALUES ('id', ?)", opts.chainId)
      })
      return new ChainService(sql, store, node, opts.chainId, access, aliases)
    } catch (e) {
      await node?.dispose().catch(() => {})
      wipe(sql)
      throw e instanceof ServiceError ? e : new ServiceError(400, `bad dump: ${msg(e)}`)
    }
  }

  readonly acl: ACL = chainAcl((fn, args) => this.call(ChainAccess.abi, fn, args))

  private call(abi: Abi, fn: string, args: unknown[] = [], to: Address = this.access): Promise<any> {
    return this.node.read((n) => ethCall(n, to, abi, fn, args))
  }

  // ponytail: cached for the service's life, so re-registering the "onboarding" alias isn't seen until the DO restarts;
  // re-read it (or listen for Aliases.Registered) if root's Onboarding is ever replaced.
  #onboarding: Address | null = null
  /** Root: the Onboarding registered as alias "onboarding" (null if none yet; cached once found). */
  async onboarding(): Promise<Address | null> {
    this.#onboarding ??= (await this.alias('onboarding')) ?? null
    return this.#onboarding
  }

  /** The contract registered in Aliases as `name`, if any. */
  async alias(name: string): Promise<Address | undefined> {
    const { target } = await this.call(Aliases.abi, 'get', [name], this.aliases)
    return BigInt(target) !== 0n ? target : undefined
  }

  /** eth_call `data` to `to` as `from` on the head state; a revert throws ApiError(422, its reason). */
  readAs(from: Address, to: Address, data: Hex): Promise<Hex> {
    return this.node.read((n) => callAs(n, from, to, data))
  }

  async #needOnboarding(): Promise<Address> {
    const a = await this.onboarding()
    if (!a) throw new ServiceError(503, 'onboarding not set up on root')
    return a
  }

  /** Root: whether root's Onboarding holds a grant of `chainId` to `signer`. */
  async isDeployAllowed(signer: string, chainId: string): Promise<boolean> {
    return this.call(Onboarding.abi, 'isDeployAllowed', [signer, chainId], await this.#needOnboarding())
  }

  async info(): Promise<RemoteChainInfo> {
    return { chainId: this.chainId, head: summary(this.node.head()), admin: await this.call(ChainAccess.abi, 'admin'), access: this.access, aliases: this.aliases }
  }

  head(): BlockSummary { return summary(this.store.head()) }

  canRead(addr: string): Promise<boolean> { return this.acl.canRead(addr as Address) }
  canWrite(addr: string): Promise<boolean> { return this.acl.canWrite(addr as Address) }
  /** Admin, writer or reader: excludes keys that can read only because readOpen is on. */
  async isMember(addr: string): Promise<boolean> {
    return (await this.call(ChainAccess.abi, 'isReader', [addr])) || (await this.canWrite(addr))
  }

  async nonceOf(addr: string): Promise<number> {
    return Number(await this.node.read((n) => n.request({ method: 'eth_getTransactionCount', params: [addr, 'latest'] })))
  }

  /**
   * Mine `txs` (one block, or two when a tx is funded by an earlier one; see ChainNode.apply) and answer each in order: a tx already on chain answers its block (a resend is
   * idempotent), the rest are mined or refused by the node. The signer must be a writer, or a session key whose session grants each
   * tx's target (refused per tx otherwise); any submitter's zero-value `act` call to a SignedActions is admitted (the contract checks the signature); tx senders are not checked.
   */
  submit(signer: string, txs: Hex[], timestamp: number): Promise<SubmitResult> {
    return this.#write(() => this.#submit(signer, txs, timestamp))
  }

  /** Writes (submit, redeem) run one at a time, checks and block together, so no other block lands between them. */
  #write<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#writes.then(fn)
    this.#writes = run.catch(() => {})
    return run
  }

  async #submit(signer: string, txs: Hex[], timestamp: number): Promise<SubmitResult> {
    if (!txs.every((t) => isHex(t))) throw new ServiceError(400, 'bad tx: txs must be hex strings')
    // only the submitting key is checked; what a tx's own sender may do is up to the contracts
    const a = signer.toLowerCase()
    const writer = await this.canWrite(a)
    // a non-writer's signed action is admitted when its target answers eip712Domain() as "mychain" (a SignedActions: it checks the signature);
    // not a contract's fallback(). One eth_call per target per request; a revert or bad decode is not admitted.
    const acts = new Set<Hex>()
    if (!writer) {
      const domains = new Map<string, Promise<boolean>>()
      for (const t of txs) {
        const to = actTarget(t)
        if (!to) continue
        const k = to.toLowerCase()
        if (!domains.has(k)) domains.set(k, this.call(KeyGroup.abi, 'eip712Domain', [], to).then((d) => d[1] === 'mychain', () => false))
        if (await domains.get(k)) acts.add(keccak256(t))
      }
    }
    // not a writer: a session key, if sessions are on, may send txs to the targets its session grants (worker clock `timestamp`)
    if (!writer && !(await this.acl.sessions()) && !acts.size) throw new ServiceError(403, `${a} is not a writer on this chain`)
    const hashes = txs.map((t) => keccak256(t))
    let fresh = txs.filter((_, i) => this.store.blockOf(hashes[i]!) === undefined)
    // a refused tx is refused alone, the rest of the batch goes on
    const refusals = new Map<Hex, string>()
    if (!writer) {
      // every other tx, fresh or already mined: a resend must not tell a non-writer its block or its revert reason
      const grants = new Map<string, Promise<boolean | null>>() // one canCall per target per request
      for (const t of txs) {
        // a signed action is admitted (its result is reported: it was admitted); the contract checks the signature
        if (acts.has(keccak256(t))) continue
        let tx: ReturnType<typeof parseTransaction>
        try { tx = parseTransaction(t) } catch (e) { refusals.set(keccak256(t), `bad tx: ${msg(e)}`); continue }
        // 7702 authorizations set code and nonces on other accounts: outside any grant (as claim and redeem refuse them)
        if ('authorizationList' in tx) { refusals.set(keccak256(t), `${a} can't send authorizations on this chain`); continue }
        const to = tx.to ?? undefined
        // a creation is refused before any Session is asked: a session never deploys
        if (!to) { refusals.set(keccak256(t), `${a} can't deploy contracts on this chain`); continue }
        const k = to.toLowerCase()
        if (!grants.has(k)) grants.set(k, this.acl.canCall(a as Address, to, true, timestamp))
        if ((await grants.get(k)) !== true) refusals.set(keccak256(t), `${a} can't write to ${k} on this chain`)
      }
      fresh = fresh.filter((t) => !refusals.has(keccak256(t)))
    }
    // a creation needs deploy. The role is read once per request.
    if (fresh.some(isCreation) && !(await this.acl.canDeploy(a as Address))) {
      for (const t of fresh) if (isCreation(t)) refusals.set(keccak256(t), `${a} can't deploy contracts on this chain`)
      fresh = fresh.filter((t) => !isCreation(t))
    }
    const { results } = fresh.length ? await this.node.apply(timestamp, fresh).catch((e) => { throw new ServiceError(e instanceof NodeFault ? 503 : 400, `block rejected: ${msg(e)}`) }) : { results: [] }
    const errors = new Map([...refusals, ...results.flatMap((r) => (r.ok ? [] : [[r.hash, r.error] as const]))])
    const blocks = new Map<number, StoredReceipt[]>()
    const status = (hash: Hex, n: number) => {
      if (!blocks.has(n)) blocks.set(n, this.store.blocks(n, n)[0]!.receipts as StoredReceipt[])
      return blocks.get(n)!.find((r) => r.transactionHash === hash)?.status
    }
    return {
      head: summary(this.node.head()),
      // looked up after the block, so a tx sent twice in one request answers mined for both copies
      results: await Promise.all(hashes.map(async (hash, i): Promise<TxResult> => {
        // refusals first: a non-writer's refused resend of a mined tx stays refused (a writer's refusals are never mined txs)
        const block = refusals.has(hash) ? undefined : this.store.blockOf(hash)
        if (block !== undefined) return status(hash, block) === 0 ? { hash, result: 'mined', block, reverted: await this.#whyReverted(txs[i]!) } : { hash, result: 'mined', block }
        // classed on the leading clause, as webevm and #admit word it; a decode error may mention "nonce" too
        const reason = errors.get(hash) ?? 'not in the mined block'
        return { hash, result: 'refused', code: /^nonce too (low|high)/.test(reason) ? 'nonce' : 'invalid', reason }
      })),
    }
  }

  /** POST call: eth_call `data` to `to` as `signer`, if its session grants reading `to` at the worker's clock `at` (sessions off: if it reads the chain). */
  async callAs(signer: string, to: Address, data: Hex, at: number): Promise<Hex> {
    const a = signer.toLowerCase() as Address
    const ok = (await this.acl.canCall(a, to, false, at)) ?? (await this.canRead(a))
    if (!ok) throw new ServiceError(403, `${a} can't read ${to.toLowerCase()} on this chain`)
    return this.readAs(a, to, data).catch((e) => { throw e instanceof ApiError ? new ServiceError(e.status, e.message) : e })
  }

  /**
   * A reverted tx's reason: re-run as an eth_call at the head, Error(string) decoded; else `tx reverted`.
   * ponytail: the head is the state after the tx's block (the node keeps no history), so a revert that depended on that block's
   * earlier txs may re-run differently and report `tx reverted`; turn on webevm's stateHistory to re-run at the block before.
   */
  async #whyReverted(raw: Hex): Promise<string> {
    try {
      const tx = parseTransaction(raw)
      const from = await recoverTransactionAddress({ serializedTransaction: raw as never })
      await this.node.read((n) => n.request({ method: 'eth_call', params: [{ from, to: tx.to, data: tx.data, value: toHex(tx.value ?? 0n), gas: toHex(tx.gas ?? 0n) }, 'latest'] }))
    } catch (e) {
      const r = revertReason((e as { data?: unknown } | null | undefined)?.data)
      if (r !== undefined) return r
    }
    return 'tx reverted'
  }

  /**
   * Root chain only: mine `claim` (a `claim(code)` to ChainAccess sent by `signer`) as its own block.
   * The invite is checked first (inside the write queue), so a bad code never reaches a block.
   */
  redeem(signer: string, claim: Hex, timestamp: number): Promise<{ codeHash: Hex }> {
    return this.#write(() => this.#redeem(signer, claim, timestamp))
  }

  async #redeem(signer: string, claim: Hex, timestamp: number): Promise<{ codeHash: Hex }> {
    const { hash, grants } = await this.#invite(signer, claim, timestamp)
    // a reader/writer invite on root is a valid claim on-chain, but not a deploy code
    if ((grants & GRANT_CREATE_CHAIN) === 0) throw new ServiceError(403, 'not a deploy code')
    await this.#claim(claim, timestamp)
    return { codeHash: hash }
  }

  /**
   * A device joins: mine `claim` (a `claim(code)` to this chain's ChainAccess sent by `signer`) as its own block,
   * only if the invite grants reader, writer or deploy (a create-chain code adds no role). Same precheck as `redeem`.
   */
  join(signer: string, claim: Hex, timestamp: number): Promise<{ head: BlockSummary; role: 'reader' | 'writer' }> {
    return this.#write(async () => {
      const { grants } = await this.#invite(signer, claim, timestamp)
      if ((grants & (GRANT_READER | GRANT_WRITER | GRANT_DEPLOY)) === 0) throw new ServiceError(403, BAD_CODE)
      const head = await this.#claim(claim, timestamp)
      return { head, role: grants & (GRANT_WRITER | GRANT_DEPLOY) ? 'writer' : 'reader' }
    })
  }

  /**
   * Root: mine `raw` (a `redeem(code, chainId)` to root's Onboarding sent by `signer`) as its own block. Checked first like
   * a claim, so a refused code (reason from `whyNot`) or a tx for another chain id never reaches a block.
   */
  redeemGrant(signer: string, raw: Hex, chainId: string, timestamp: number): Promise<void> {
    return this.#write(async () => {
      const onb = await this.#needOnboarding()
      let code: string
      let tx: ReturnType<typeof parseTransaction>
      try {
        tx = parseTransaction(raw)
        if (tx.to?.toLowerCase() !== onb.toLowerCase()) throw new Error("not sent to root's Onboarding")
        if (tx.value) throw new Error('redeem tx must send no value')
        if (tx.accessList?.length || 'authorizationList' in tx) throw new Error('redeem tx must not carry an access list')
        const d = decodeFunctionData({ abi: Onboarding.abi, data: tx.data! })
        if (d.functionName !== 'redeem') throw new Error('not a redeem(code, chainId) call')
        if (d.args[1] !== chainId) throw new Error("its chain id is not the request's")
        code = d.args[0] as string
      } catch (e) {
        throw new ServiceError(400, `bad redeem tx: ${msg(e)}`)
      }
      if ((await sender(raw)) !== signer.toLowerCase()) throw new ServiceError(403, 'redeem tx must be sent by the request signer')
      const whyNot = async () => (await this.call(Onboarding.abi, 'whyNot', [code, chainId], onb)) as string
      const no = await whyNot()
      if (no) throw new ServiceError(403, no)
      // eth_estimateGas, as #invite: the redeem must succeed at the tx's gas limit
      const need = await this.node.read((n) => n.request({ method: 'eth_estimateGas', params: [{ from: signer, to: onb, data: tx.data }, 'latest'] }))
        .then(BigInt, () => null)
      if (need === null || (tx.gas ?? 0n) < need) throw new ServiceError(403, 'redeem tx would revert')
      // whyNot ran at the last block's time; a code that expired since reverts in its block, and says so here
      await this.#claim(raw, timestamp, 'redeem', async () => (await whyNot()) || 'redeem reverted')
    })
  }

  /** Parse and check a claim tx against its live invite; throws before anything is mined. Call inside the write queue. */
  async #invite(signer: string, claim: Hex, timestamp: number): Promise<{ hash: Hex; grants: number }> {
    let code: string
    let tx: ReturnType<typeof parseTransaction>
    try {
      tx = parseTransaction(claim)
      if (tx.to?.toLowerCase() !== this.access.toLowerCase()) throw new Error("not sent to this chain's ChainAccess")
      if (tx.value) throw new Error('claim tx must send no value')
      // the gas estimate below is for the bare call: an access list (or 7702 authorizations) would add intrinsic gas it misses
      if (tx.accessList?.length || 'authorizationList' in tx) throw new Error('claim tx must not carry an access list')
      const d = decodeFunctionData({ abi: ChainAccess.abi, data: tx.data! })
      if (d.functionName !== 'claim') throw new Error('not a claim(code) call')
      code = d.args[0] as string
    } catch (e) {
      throw new ServiceError(400, `bad claim tx: ${msg(e)}`)
    }
    if ((await sender(claim)) !== signer.toLowerCase()) throw new ServiceError(403, 'claim tx must be sent by the request signer')
    const hash = codeHash(code)
    const [expiry, usesLeft, grants] = await this.call(ChainAccess.abi, 'invites', [hash])
    // mirrors ChainAccess.claim's require (block.timestamp <= expiry); writes are serialised, so the state can't change before the block
    if (usesLeft === 0 || timestamp > Number(expiry)) throw new ServiceError(403, BAD_CODE)
    // a claim can pass the checks above and still revert in its block (e.g. too little gas), so simulate it and mine nothing.
    // eth_estimateGas, not eth_call: webevm's eth_call does not charge intrinsic gas against `gas`; the estimate is the
    // smallest gas limit at which the claim succeeds, and throws if it reverts at any limit.
    const need = await this.node.read((n) => n.request({ method: 'eth_estimateGas', params: [{ from: signer, to: this.access, data: tx.data }, 'latest'] }))
      .then(BigInt, () => null)
    if (need === null || (tx.gas ?? 0n) < need) throw new ServiceError(403, BAD_CODE)
    return { hash, grants: Number(grants) }
  }

  /** Mine `claim` alone; a revert is a 403 with `reverted()`'s reason. */
  async #claim(claim: Hex, timestamp: number, what = 'claim', reverted = async () => BAD_CODE): Promise<BlockSummary> {
    const { block: blk, results: [r] } = await this.node.apply(timestamp, [claim]).catch((e) => { throw new ServiceError(e instanceof NodeFault ? 503 : 400, `${what} rejected: ${msg(e)}`) })
    if (!blk) throw new ServiceError(400, `${what} rejected: ${r && !r.ok ? r.error : 'not mined'}`)
    if ((blk.receipts[0] as { status: number }).status !== 1) throw new ServiceError(403, await reverted())
    return summary(blk.header)
  }

  recordRedeem(hash: Hex, by: string, chainId: string, at: number): void {
    this.sql.exec('INSERT INTO redeems VALUES (?, ?, ?, ?)', hash, by, chainId, at)
  }

  /** Every invite ever issued (expiry from its latest Invited event, uses left from state), with its recorded redeems. */
  async codes(): Promise<CodeRecord[]> {
    // ponytail: scans every stored block's receipts; index Invited events in a table if chains grow long
    const expiry = new Map<Hex, number>()
    for (const b of this.store.blocks(0, this.node.head().number))
      for (const l of parseEventLogs({ abi: ChainAccess.abi, eventName: 'Invited', logs: (b.receipts as { logs: any[] }[]).flatMap((r) => r.logs) }))
        if (l.address.toLowerCase() === this.access.toLowerCase()) expiry.set(l.args.codeHash, Number(l.args.expiry))
    const out: CodeRecord[] = []
    for (const [hash, exp] of expiry) {
      const [, usesLeft] = await this.call(ChainAccess.abi, 'invites', [hash])
      const redeemed = this.sql.exec('SELECT by, chainId, at FROM redeems WHERE hash = ? ORDER BY at', hash)
        .map((r) => ({ by: r.by as Address, chainId: r.chainId as string, at: r.at as number }))
      out.push({ hash, expiry: exp, usesLeft: Number(usesLeft), redeemed })
    }
    return out
  }

  /** Current state and the last 256 headers, enough to start a follower at `head`. */
  async state(): Promise<{ head: BlockSummary; dump: SerializedState }> {
    const dump = this.store.stateDump() // synchronous, so head and dump are the same block
    return { head: summary(dump.blocks.at(-1)!), dump }
  }

  /** Up to `limit` (at most 100) blocks after `after`, at most MAX_PAGE_BYTES of them (but at least one), and the head. */
  blocks(after: number, limit = MAX_BLOCKS): { head: BlockSummary; blocks: BlockRecord[] } {
    const head = this.store.head()
    return { head: summary(head), blocks: this.store.blocks(after + 1, Math.min(after + Math.min(limit, MAX_BLOCKS), head.number), MAX_PAGE_BYTES) }
  }

  /**
   * Record a device's position: only when `block` is past the stored one, or the stored one is a minute old.
   * The stored block never goes down, and an empty name keeps the stored one.
   */
  touch(address: string, name: string | undefined, block: number, at: number): void {
    const sql = this.sql
    const addr = address.toLowerCase()
    const [row] = sql.exec('SELECT name, block, seenAt FROM cursors WHERE address = ?', addr)
    if (row && block <= Number(row.block) && at - Number(row.seenAt) < CURSOR_REFRESH_S) return
    sql.exec('INSERT OR REPLACE INTO cursors VALUES (?, ?, ?, ?)', addr, name || (row?.name ?? null), Math.max(block, Number(row?.block ?? block)), at)
  }

  /** The access list (admin, writers, readers; each once, with its highest role) joined with the devices' cursors. */
  async nodes(): Promise<NodesView> {
    const head = summary(this.store.head()) // before the awaits, so a block landing meanwhile never overstates `behind`
    const [admin, { write, read, deploy, deployRole, readOpen, admins }] = await Promise.all([this.call(ChainAccess.abi, 'admin') as Promise<Address>, this.acl.list()])
    // a KeyGroup admin: its keys are the admin members, the group's own address isn't a member
    const writers = write.filter((a) => a !== admin && !admins.includes(a)), readers = read.filter((a) => !write.includes(a))
    const dep = new Set(deploy.map((d) => d.toLowerCase()))
    const cursors = new Map(this.sql.exec('SELECT * FROM cursors').map((r) => [r.address as string, r]))
    const members: Member[] = []
    const seen = new Set<string>()
    for (const [role, list] of [['admin', admins], ['writer', writers], ['reader', readers]] as const)
      for (const address of list) {
        const key = address.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        const c = cursors.get(key)
        members.push(c
          ? { address, role, deploy: role === 'admin' || dep.has(key), ...(c.name == null ? {} : { name: c.name as string }), block: Number(c.block), behind: Math.max(0, head.number - Number(c.block)), seenAt: Number(c.seenAt) }
          : { address, role, deploy: role === 'admin' || dep.has(key) })
      }
    return { head, admin, readOpen, deployRole, members }
  }

  dump(): Promise<SerializedState> {
    return this.node.read((n) => n.dumpState())
  }

  dispose(): Promise<void> {
    return this.node.dispose()
  }
}

/** eth_call `data` to `to` as `from` on node `n`'s head; a revert throws ApiError(422, its reason). */
export function callAs(n: { request(a: { method: string; params: unknown[] }): Promise<unknown> }, from: Address, to: Address, data: Hex): Promise<Hex> {
  return n.request({ method: 'eth_call', params: [{ from, to, data }, 'latest'] }).then((r) => r as Hex, (e) => {
    // webevm's RpcError: code 3 is a revert, its data the revert bytes
    if ((e as { code?: unknown })?.code !== 3) throw e
    throw new ApiError(422, revertReason((e as { data?: unknown }).data) ?? (e as Error).message)
  })
}

/** Error(string)'s reason, or a Panic as `Panic(<code>)`; undefined for anything else (a custom error needs its ABI). */
function revertReason(data: unknown): string | undefined {
  try {
    if (typeof data !== 'string' || data.length <= 2) return undefined
    const r = decodeErrorResult({ data: data as Hex })
    return r.errorName === 'Error' ? (r.args[0] as string) : `${r.errorName}(${r.args.join(', ')})`
  } catch { return undefined }
}

async function ethCall(n: { request(a: { method: string; params: unknown[] }): Promise<unknown> }, to: Address, abi: Abi, fn: string, args: unknown[] = []) {
  const data = (await n.request({ method: 'eth_call', params: [{ to, data: encodeFunctionData({ abi, functionName: fn, args } as never) }, 'latest'] })) as Hex
  return decodeFunctionResult({ abi, functionName: fn, data } as never) as any
}
