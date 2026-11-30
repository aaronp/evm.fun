import {expect, test} from 'bun:test'
import {createNode} from 'webevm'
import {createPublicClient, createWalletClient, custom, parseEventLogs, type Address} from 'viem'
import {privateKeyToAccount} from 'viem/accounts'
import {HttpApi} from './index.ts'

const [A, B, C, D] = ['11', '22', '33', '44'].map((k) => privateKeyToAccount(`0x${k.repeat(32)}`))
type Account = typeof A
const target: Address = '0x00000000000000000000000000000000000000AA'
const routes = '{"version":1,"functions":[],"routes":[]}'

async function setup(fn: (c: Awaited<ReturnType<typeof ctx>>) => Promise<void>) {
  const node = await createNode({
    chainId: 31337,
    miningConfig: {type: 'auto'},
    blockEnv: {timestamp: 1_000_000n},
    initialBalances: Object.fromEntries([A, B, C, D].map((a) => [a.address, 10n ** 21n])),
  })
  try {
    await fn(await ctx(node))
  } finally {
    await node.dispose()
  }
}

async function ctx(node: Awaited<ReturnType<typeof createNode>>) {
  const transport = custom({request: ({method, params}: any) => node.request({method, params}) as any})
  const pub = createPublicClient({transport})
  const wallet = (a: Account) => createWalletClient({account: a, transport})
  const api = (await pub.waitForTransactionReceipt({
    hash: await wallet(A).deployContract({abi: HttpApi.abi, bytecode: HttpApi.bytecode, args: [target, routes], chain: null}),
  })).contractAddress!
  // fixed gas so a revert is mined (status 'reverted') instead of failing estimation
  const send = async (from: Account, fn: string, args: unknown[]) =>
    pub.waitForTransactionReceipt({hash: await wallet(from).writeContract({address: api, abi: HttpApi.abi, functionName: fn, args, chain: null, gas: 500_000n} as any)})
  const read = (fn: string, args: unknown[] = []) => pub.readContract({address: api, abi: HttpApi.abi, functionName: fn, args} as any)
  return {send, read}
}

test('deploys with target, routes and admin', () => setup(async ({read}) => {
  expect(await read('target')).toBe(target)
  expect(await read('routes')).toBe(routes)
  expect(await read('admin')).toBe(A.address)
  expect(await read('canCall', [A.address])).toBe(true)
  expect(await read('canEdit', [A.address])).toBe(true)
  expect(await read('canCall', [B.address])).toBe(false)
}), 60_000)

test('callers can call but not edit; Access emitted; removal removes', () => setup(async ({send, read}) => {
  const r = await send(A, 'setCaller', [B.address, true])
  const [ev] = parseEventLogs({abi: HttpApi.abi, logs: r.logs, eventName: 'Access'}) as any[]
  expect(ev.args).toEqual({who: B.address, role: 'caller', on: true})
  expect(await read('canCall', [B.address])).toBe(true)
  expect(await read('canEdit', [B.address])).toBe(false)
  expect(await read('callers')).toEqual([B.address])
  await send(A, 'setCaller', [B.address, true])
  expect(await read('callers')).toEqual([B.address])
  await send(A, 'setCaller', [B.address, false])
  expect(await read('callers')).toEqual([])
  expect(await read('canCall', [B.address])).toBe(false)
}), 60_000)

test('editors can setRoutes; others revert; editor list stays consistent', () => setup(async ({send, read}) => {
  await send(A, 'setEditor', [C.address, true])
  expect(await read('editors')).toEqual([C.address])
  expect(await read('canCall', [C.address])).toBe(true)
  const r = await send(C, 'setRoutes', ['{"version":1}'])
  expect(r.status).toBe('success')
  expect(parseEventLogs({abi: HttpApi.abi, logs: r.logs, eventName: 'RoutesSet'})).toHaveLength(1)
  expect(await read('routes')).toBe('{"version":1}')
  await send(A, 'setCaller', [B.address, true])
  expect((await send(B, 'setRoutes', ['x'])).status).toBe('reverted')
  expect(await read('routes')).toBe('{"version":1}')
  await send(A, 'setEditor', [C.address, false])
  expect(await read('editors')).toEqual([])
  expect((await send(C, 'setRoutes', ['x'])).status).toBe('reverted')
}), 60_000)

test('only the admin manages access; setAdmin moves admin', () => setup(async ({send, read}) => {
  expect((await send(B, 'setCaller', [B.address, true])).status).toBe('reverted')
  expect((await send(B, 'setEditor', [B.address, true])).status).toBe('reverted')
  expect((await send(B, 'setAdmin', [B.address])).status).toBe('reverted')
  await send(A, 'setAdmin', [D.address])
  expect(await read('admin')).toBe(D.address)
  expect(await read('canEdit', [D.address])).toBe(true)
  expect((await send(A, 'setCaller', [B.address, true])).status).toBe('reverted')
}), 60_000)
