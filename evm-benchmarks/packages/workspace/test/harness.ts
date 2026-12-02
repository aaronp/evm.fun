// An in-process worker with root, its identity (`me`, admin `admin`'s KeyGroup) and Onboarding, for the workspace tests.
import { encodeFunctionData, keccak256, toBytes, type Abi, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { KeyEntries } from '@evmb/contracts'
import { BrowserKeyVault, MemoryKeyPersistence, passphraseProvider } from '@evmb/keys'
import { ChainHost, MemoryFollowerStore, NodeClient, ensureRootIdentity, handle, issueTx, mined, prepareChain, type ChainHandleLike } from '@evmb/node'
import { createSessions, createWallets, type Sessions, type Wallets } from '@mychain/signer'
import { localWallet, type KeyVault } from '@mychain/wallet-local'
import { MemoryWorkspaceStorage, Workspace } from '../src'
import { bunSql } from '../../node/test/bunSql'
import { wasm } from '../../node/test/workload'

export { wasm }
export const adminKey = keccak256(toBytes('w-admin')), admin = privateKeyToAccount(adminKey)
export const now = () => Math.floor(Date.now() / 1000)
/** Workspace options for tests that sign no identity action or code: no wallets. */
export const noWallets = { wallets: createWallets(), defaultWallet: 'this-browser' }

/** A chain-wide grant: what the app's This browser asks for its current key. */
export const ANY = { chain: '*', chainId: 31337, contract: '*', deploy: true } as const
/** A This browser wallet over `keys` that grants and signs without asking. */
export const browser = (keys: KeyVault) => localWallet(keys, { decide: async (_r, held) => ({ key: held[0]!, mode: 'wallet', policy: 'auto' }), confirm: async () => true })
/** Sessions over `wallets` with `me`, held by wallet `id`, the current key (chain-wide). */
export async function sessionIn(wallets: Wallets, id: string, me: Address): Promise<Sessions> {
  const sessions = createSessions(wallets)
  await sessions.choose(id, { ...ANY, purpose: 'Sign in', keys: [me] })
  return sessions
}
/** Sessions with `me` (held by `keys`) the current key, through a This browser wallet of their own (id `this-browser`). */
export function sessionOf(keys: KeyVault, me: Address): Promise<Sessions> {
  const ws = createWallets()
  ws.register('this-browser', browser(keys), 'This browser')
  return sessionIn(ws, 'this-browser', me)
}

/** Starts the worker (root created, its identity and Onboarding set up); `stop` in afterAll. */
export async function startWorker() {
  const hosts = new Map<string, ChainHost>()
  const chainHost = (id: string): ChainHandleLike => {
    let h = hosts.get(id)
    if (!h) hosts.set(id, (h = new ChainHost(bunSql(), wasm, { rootAdmin: admin.address, chain: chainHost })))
    return h
  }
  const srv = Bun.serve({ port: 0, fetch: (r) => handle(r, { chain: chainHost }) })
  const url = `http://localhost:${srv.port}`
  const as = (a: typeof admin) => new NodeClient(url, a)
  await as(admin).createChain(await prepareChain(admin))
  const { onboarding: onb, admin: me } = await ensureRootIdentity(as(admin), admin)
  const access = (await as(admin).health()).root!.access
  let n = 0
  /** The admin issues a fresh 1-use code, straight on root. */
  const issue = async (ttl = 600) => {
    const code = `CODE${++n}`
    const a = as(admin)
    mined(await a.submit('root', [await issueTx(admin, await a.nonce('root'), onb, code, `label ${n}`, now() + ttl, 1)]))
    return code
  }
  /** The admin sends `functionName(args)` to `to` on root (gas-free). */
  const adminCall = async (to: Address, abi: Abi, functionName: string, args: unknown[]) => {
    const a = as(admin)
    const data = encodeFunctionData({ abi, functionName, args } as never)
    mined(await a.submit('root', [await admin.signTransaction({ type: 'eip1559', chainId: 31337, nonce: await a.nonce('root'), to, data, gas: 500_000n, maxFeePerGas: 0n, maxPriorityFeePerGas: 0n })]))
  }
  /** The admin sets up root's bootstrap (setupChain: `admins`, `policy`, `keys`), then registers each `[key, walletId]` in `keys`. */
  const rootEntries = async (entries: [Address, string][]) => {
    const persistence = new MemoryKeyPersistence()
    const keys = new BrowserKeyVault({ persistence, provider: passphraseProvider({ persistence, ask: async () => 'pw' }) })
    await keys.importKey(adminKey)
    const ws = await Workspace.open({ workerUrl: url, sessions: await sessionOf(keys, admin.address), storage: new MemoryWorkspaceStorage(), wasm, followerStore: new MemoryFollowerStore(), ...noWallets })
    try {
      await ws.setupChain('root')
      const at = (await ws.contracts('root')).find((c) => c.name === 'keys')!.address
      for (const [k, walletId] of entries) await adminCall(at, KeyEntries.abi, 'register', [k, '0x', 'secp256k1', 'k', walletId])
    } finally { await ws.dispose() }
  }
  return { url, onb, me, access, as, issue, adminCall, rootEntries, hosts, stop: () => srv.stop(true) }
}
