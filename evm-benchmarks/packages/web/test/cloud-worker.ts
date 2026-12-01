// The worker stand-in for the cloud tests: packages/node's router over in-process ChainHosts on bun:sqlite, with root
// (its identity and Onboarding) set up as `make dev-services` does.
import type { LocalAccount } from 'viem'
import { ChainHost, handle, type ChainHandleLike } from '@evmb/node/src/router'
import { NodeClient, mined, prepareChain } from '@evmb/node/src/client'
import { ensureRootIdentity, issueTx, redeemTx } from '@evmb/node/src/onboarding'
import { bunSql } from '@evmb/node/test/bunSql'
import { wasm } from '@evmb/node/scripts/bootstrap'

export async function startWorker(admin: LocalAccount) {
  const hosts = new Map<string, ChainHost>()
  const chainHost = (id: string): ChainHandleLike => {
    let h = hosts.get(id)
    if (!h) hosts.set(id, (h = new ChainHost(bunSql(), wasm, { rootAdmin: admin.address, chain: chainHost })))
    return h
  }
  const srv = Bun.serve({ port: 0, fetch: (r) => handle(r, { chain: chainHost }) })
  const url = `http://localhost:${srv.port}`
  const a = new NodeClient(url, admin)
  await a.createChain(await prepareChain(admin))
  const { onboarding } = await ensureRootIdentity(a, admin)
  let n = 0
  /** A fresh 1-use code on root's Onboarding, issued by the root key (an issuer). */
  const issue = async () => {
    const code = `CODE${++n}`
    mined(await a.submit('root', [await issueTx(admin, await a.nonce('root'), onboarding, code, `test ${n}`, Math.floor(Date.now() / 1000) + 600, 1)]))
    return code
  }
  /** `owner` deploys a fresh chain (its own ChainAccess and Aliases, `owner` admin) with a fresh code, as evm.fun's Deploy does. */
  const deploy = async (owner: LocalAccount) => {
    const c = new NodeClient(url, owner)
    const chainId = crypto.randomUUID(), p = await prepareChain(owner), code = await issue()
    return (await c.createChain({ dump: p.dump, aliases: p.aliases, chainId, redeem: await redeemTx(owner, await c.nonce('root'), onboarding, code, chainId) })).chainId
  }
  return { url, onboarding, issue, deploy, stop: () => srv.stop(true) }
}
