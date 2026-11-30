// Create the root chain on a worker: bun packages/node/scripts/bootstrap.ts <url> <envfile>
// Decides from GET /health alone: no root → create it (ROOT_ADMIN_KEY from <envfile>, generated and saved if missing) and
// its identity; root without "onboarding" → its identity (needs ROOT_ADMIN_KEY); root with it → send nothing (no key needed).
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { createNode, type SerializedState } from 'webevm'
import { createRevmEngine } from 'webevm/revm'
import { NodeClient, setupTxs } from '../src/client'
import { ensureRootIdentity } from '../src/onboarding'

export const wasm = readFileSync(require.resolve('revm-wasm/revm.wasm'))

const readText = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '')
const findKey = (text: string) => text.match(/^ROOT_ADMIN_KEY=(0x[0-9a-fA-F]{64})\s*$/m)?.[1] as Hex | undefined

/** ROOT_ADMIN_KEY from `file` (KEY=value lines), generated and appended if missing. */
export function ensureKey(file: string): { key: Hex; generated: boolean } {
  const text = readText(file)
  const found = findKey(text)
  if (found) return { key: found, generated: false }
  const key = generatePrivateKey()
  writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}ROOT_ADMIN_KEY=${key}\n`)
  chmodSync(file, 0o600)
  console.log(`ROOT_ADMIN_KEY generated, saved to ${basename(file)}. To issue codes, import this key in the app (mychain.dev app: profile menu → import the key), open root, and add your devices under Your keys.`)
  return { key, generated: true }
}

/** A fresh webevm chain (chainId 31337, roots on, gas-free) with `txs` mined as block 1 if any; its dump. */
export async function freshDump(txs: Hex[] = []): Promise<SerializedState> {
  const node = await createNode({
    chainId: 31337, computeStateRoot: true, miningConfig: { type: 'manual' }, blockEnv: { baseFeePerGas: 0n },
    genesisTimestamp: BigInt(Math.floor(Date.now() / 1000)), engine: await createRevmEngine({ wasm }),
  })
  try {
    for (const raw of txs) await node.request({ method: 'eth_sendRawTransaction', params: [raw] })
    if (txs.length) await node.mine()
    return await node.dumpState()
  } finally {
    await node.dispose()
  }
}

export async function bootstrap(url: string, envFile: string) {
  let { root } = await new NodeClient(url).health()
  if (!root?.onboarding) {
    const key = root ? findKey(readText(envFile)) : ensureKey(envFile).key
    if (!key) throw new Error(`root has no identity yet and ${basename(envFile)} has no ROOT_ADMIN_KEY to set it up`)
    const client = new NodeClient(url, privateKeyToAccount(key))
    if (!root) {
      await client.createChain({ dump: await freshDump(), setup: await setupTxs(client.account!, 0, 31337) })
      console.log('root chain created')
    }
    await ensureRootIdentity(client, client.account!)
    root = (await client.health()).root
  }
  console.log(`root chain: admin ${root!.admin}, ChainAccess ${root!.access}, Onboarding ${root!.onboarding}, head #${root!.head}`)
}

if (import.meta.main) {
  const [url, envFile] = process.argv.slice(2)
  if (!url || !envFile) throw new Error('usage: bootstrap.ts <url> <envfile>')
  await bootstrap(url, envFile)
}
