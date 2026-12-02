import { expect, test } from 'bun:test'
import { parseTransaction, recoverMessageAddress, recoverTransactionAddress, recoverTypedDataAddress, type Address, type Hex } from 'viem'
import { authMessage, createSessions, createWallets, requestMessage, signRequest, WalletError, type GrantRequest, type SigningSession } from '../src/index'
import { memoryWallet } from '../src/memory'

const contract: Address = '0x00000000000000000000000000000000000000c0'
const other: Address = '0x00000000000000000000000000000000000000ff'
const SHA = 'ab'.repeat(32)

function setup() {
  const h = memoryWallet()
  const wallets = createWallets()
  wallets.register('m', h.wallet, 'Memory')
  const narrow: GrantRequest = { chain: 'c1', chainId: 31337, contract, functions: ['0x12345678'], purpose: 'test', keys: [h.held] }
  return { h, wallets, sessions: createSessions(wallets), narrow }
}
async function rejects(p: Promise<unknown>, code: WalletError['code']) {
  const e = await p.then(() => undefined, (e: unknown) => e)
  expect(e).toBeInstanceOf(WalletError)
  expect((e as WalletError).code).toBe(code)
}
const same = (a: string, b: string) => expect(a.toLowerCase()).toBe(b.toLowerCase())

test('requestMessage is the worker auth message, and a request signature recovers to the key', async () => {
  const { sessions, narrow, h } = setup()
  // signMessage carries no body: only a chain-wide grant signs it
  const s = await sessions.choose('m', { ...narrow, contract: '*' })
  const message = `cf-chain v1\nPOST /chains/c1/submit\n${SHA}\n1700000000\nn-1`
  expect(requestMessage({ method: 'POST', target: '/chains/c1/submit', bodySha256: SHA, ts: '1700000000', nonce: 'n-1' })).toBe(message)
  const sig = await s.account.signMessage({ message })
  same(await recoverMessageAddress({ message, signature: sig }), h.held)
})
test('the account signs only request auth messages, and only for its chain', async () => {
  const { sessions, narrow } = setup()
  const s = await sessions.choose('m', narrow)
  await rejects(s.account.signMessage({ message: 'hello' }), 'out-of-scope')
  await rejects(s.account.signMessage({ message: { raw: '0x1234' } }), 'out-of-scope')
  await rejects(s.account.signMessage({ message: `cf-chain v1\nPOST /chains/c1/submit\n${SHA}\n1\nn\nextra` }), 'out-of-scope')
  await rejects(s.account.signMessage({ message: `cf-chain v1\nPOST /chains/c2/submit\n${SHA}\n1\nn` }), 'out-of-scope')
})
test('the account signs an in-scope transaction through the grant: eip1559, value 0, fees 0', async () => {
  const { sessions, narrow, h } = setup()
  const s = await sessions.choose('m', narrow)
  const raw = await s.account.signTransaction({ chainId: 31337, nonce: 3, to: contract, data: '0x12345678ab', gas: 50_000n })
  same(await recoverTransactionAddress({ serializedTransaction: raw as never }), h.held)
  const p = parseTransaction(raw)
  expect(p).toMatchObject({ type: 'eip1559', chainId: 31337, nonce: 3, to: contract, data: '0x12345678ab', gas: 50_000n })
  expect([p.value ?? 0n, p.maxFeePerGas ?? 0n, p.maxPriorityFeePerGas ?? 0n]).toEqual([0n, 0n, 0n])
})
test('Review Focus 1: a narrow grant refuses another contract, a deploy, another selector, another chain', async () => {
  const { sessions, narrow } = setup()
  const s = await sessions.choose('m', narrow)
  const t = { chainId: 31337, nonce: 0, gas: 50_000n } as const
  await rejects(s.account.signTransaction({ ...t, to: other, data: '0x12345678' }), 'out-of-scope')
  await rejects(s.account.signTransaction({ ...t, data: '0x6080' }), 'out-of-scope')
  await rejects(s.account.signTransaction({ ...t, to: contract, data: '0xdeadbeef' }), 'out-of-scope')
  await rejects(s.account.signMessage({ message: requestMessage({ method: 'GET', target: '/chains/c2/nonce', bodySha256: SHA, ts: '1', nonce: 'n' }) }), 'out-of-scope')
})
test('the account refuses a transaction with value or fees it would drop', async () => {
  const { sessions, narrow } = setup()
  const s = await sessions.choose('m', { ...narrow, chain: '*', contract: '*' })
  const t = { chainId: 31337, nonce: 0, to: contract, data: '0x12345678', gas: 50_000n } as const
  const bad = [
    { value: 1n }, { maxFeePerGas: 1n }, { maxPriorityFeePerGas: 1n }, { type: 'legacy', gasPrice: 0n }, { gasPrice: 1n },
    { accessList: [{ address: contract, storageKeys: [] }] },
    { authorizationList: [{ address: contract, chainId: 31337, nonce: 0, r: '0x01', s: '0x01', yParity: 0 }] },
    { maxFeePerBlobGas: 1n }, { blobVersionedHashes: [`0x01${'00'.repeat(31)}`] }, { blobs: ['0x00'] }, { sidecars: [{}] },
  ]
  for (const b of bad) await rejects(s.account.signTransaction({ ...t, ...b } as never), 'out-of-scope')
  expect(await s.account.signTransaction(t)).toMatch(/^0x02/)
})
test('a chain-wide grant signs a deploy only with deploy: true', async () => {
  const { sessions, narrow, h } = setup()
  const t = { chainId: 31337, nonce: 0, data: '0x6080', gas: 50_000n } as const
  await rejects((await sessions.choose('m', { ...narrow, contract: '*', functions: undefined })).account.signTransaction(t), 'out-of-scope')
  const raw = await (await sessions.choose('m', { ...narrow, contract: '*', functions: undefined, deploy: true })).account.signTransaction(t)
  same(await recoverTransactionAddress({ serializedTransaction: raw as never }), h.held)
})
test('the account signs an Action (bigints made JSON-safe)', async () => {
  const { sessions, narrow, h } = setup()
  const s = await sessions.choose('m', narrow)
  const td = {
    domain: { name: 'KeyGroup', version: '1', chainId: 31337, verifyingContract: contract },
    types: { Action: [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }] },
    primaryType: 'Action',
    message: { data: '0x12345678ab' as Hex, nonce: `0x${'00'.repeat(32)}` as Hex, deadline: 1_900_000_000n },
  } as const
  const sig = await s.account.signTypedData(td)
  same(await recoverTypedDataAddress({ ...td, signature: sig }), h.held)
  await rejects(s.account.signTypedData({ ...td, domain: { ...td.domain, verifyingContract: other } }), 'out-of-scope')
})
test('createSessions: choose, current, onChange, clear', async () => {
  const { sessions, narrow, h } = setup()
  expect(sessions.current()).toBeUndefined()
  const seen: (SigningSession | undefined)[] = []
  const off = sessions.onChange(s => seen.push(s))
  const s = await sessions.choose('m', narrow)
  expect(s).toMatchObject({ key: h.held, wallet: 'm' })
  same(s.account.address, h.held)
  expect(s.grant.scope.contract).toBe(contract)
  expect(sessions.current()).toBe(s)
  sessions.clear()
  expect(sessions.current()).toBeUndefined()
  expect(seen).toEqual([s, undefined])
  off()
  await sessions.choose('m', narrow)
  expect(seen).toHaveLength(2)
})
test('createSessions: an unknown wallet is not-found; a denied grant keeps the current session', async () => {
  const { sessions, narrow, h } = setup()
  await rejects(sessions.choose('nope', narrow), 'not-found')
  const s = await sessions.choose('m', narrow)
  h.answer('deny')
  await rejects(sessions.choose('m', narrow), 'denied')
  expect(sessions.current()).toBe(s)
})
test('createSessions: a slower earlier choose does not replace a later one', async () => {
  const { sessions, narrow, wallets, h } = setup()
  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  wallets.register('slow', { ...h.wallet, grant: async r => { await gate; return h.wallet.grant(r) } })
  const first = sessions.choose('slow', narrow)
  const second = await sessions.choose('m', narrow)
  release()
  await first
  expect(sessions.current()).toBe(second)
})

const tick = () => new Promise(r => setTimeout(r, 0))
const t0 = { chainId: 31337, nonce: 0, to: contract, data: '0x12345678', gas: 50_000n } as const

test('createSessions: a later choose that fails does not cancel an earlier one in flight', async () => {
  const { sessions, narrow, wallets, h } = setup()
  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  wallets.register('slow', { ...h.wallet, grant: async r => { await gate; return h.wallet.grant(r) } })
  const first = sessions.choose('slow', narrow)
  await rejects(sessions.choose('nope', narrow), 'not-found')
  h.answer('deny')
  await rejects(sessions.choose('m', narrow), 'denied')
  h.answer('approve')
  release()
  const s = await first
  expect(sessions.current()).toBe(s)
  await tick()
  expect(await s.account.signTransaction(t0)).toMatch(/^0x02/)
})
test('createSessions: a replaced, cleared or superseded grant is revoked', async () => {
  const { sessions, narrow, wallets, h } = setup()
  const a = await sessions.choose('m', narrow)
  const b = await sessions.choose('m', narrow)
  await tick()
  await rejects(a.account.signTransaction(t0), 'revoked')
  expect(await b.account.signTransaction(t0)).toMatch(/^0x02/)
  sessions.clear()
  await tick()
  await rejects(b.account.signTransaction(t0), 'revoked')

  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  wallets.register('slow', { ...h.wallet, grant: async r => { await gate; return h.wallet.grant(r) } })
  const stale = sessions.choose('slow', narrow)
  const c = await sessions.choose('m', narrow)
  release()
  const s = await stale
  await tick()
  expect(sessions.current()).toBe(c)
  await rejects(s.account.signTransaction(t0), 'revoked')
  expect(await c.account.signTransaction(t0)).toMatch(/^0x02/)
})
test('createSessions: a revoke that fails is ignored', async () => {
  const { sessions, narrow, wallets, h } = setup()
  let tried = 0
  wallets.register('bad', { ...h.wallet, grant: async r => ({ ...await h.wallet.grant(r), revoke: () => { tried++; throw new Error('gone') } }) })
  await sessions.choose('bad', narrow)
  await sessions.choose('m', narrow)
  sessions.clear()
  await tick()
  expect(tried).toBe(1)
  expect(sessions.current()).toBeUndefined()
})

test('a narrow session signs request auth through signRequest, with the body: nonce, submit, a call to its contract; nothing else', async () => {
  const { sessions, narrow, h } = setup()
  const s = await sessions.choose('m', narrow)
  const ok = async (method: string, path: string, body: string) => {
    const url = new URL(path, 'http://w')
    const a = await signRequest(s.account, method, url, body)
    same(await recoverMessageAddress({ message: await authMessage(method, url, body, a.ts, a.nonce), signature: a.sig }), h.held)
  }
  await ok('GET', '/chains/c1/nonce', '')
  await ok('POST', '/chains/c1/submit', JSON.stringify({ txs: [] }))
  await ok('POST', '/chains/c1/call', JSON.stringify({ to: contract, data: '0x12' }))
  for (const [m, p, b] of [['POST', '/chains/c1/call', JSON.stringify({ to: other, data: '0x12' })], ['GET', '/chains/c1', ''], ['GET', '/chains/c1/blocks?after=1', '']])
    await rejects(signRequest(s.account, m!, new URL(p!, 'http://w'), b!), 'out-of-scope')
  // the message alone (no body) is refused for a narrow grant
  await rejects(s.account.signMessage({ message: `cf-chain v1\nGET /chains/c1/nonce\n${SHA}\n1\nn` }), 'out-of-scope')
})
test('createSessions: a session whose wallet refuses unavailable, revoked or not-found is cleared; out-of-scope keeps it', async () => {
  for (const code of ['unavailable', 'revoked', 'not-found'] as const) {
    const { h, wallets, sessions, narrow } = setup()
    let dead = false
    wallets.register('p', { ...h.wallet, grant: async (r) => { const g = await h.wallet.grant(r); return { ...g, signer: () => ({ key: g.key, sign: (p, why) => (dead ? Promise.reject(new WalletError(code)) : g.signer().sign(p, why)) }) } } })
    const seen: unknown[] = []
    sessions.onChange((x) => seen.push(x))
    const s = await sessions.choose('p', narrow)
    await rejects(s.account.signTransaction({ type: 'eip1559', chainId: 31337, nonce: 0, to: other, data: '0x12345678', gas: 1n }), 'out-of-scope')
    expect(sessions.current()).toBe(s)
    dead = true
    await rejects(s.account.signTransaction({ type: 'eip1559', chainId: 31337, nonce: 0, to: contract, data: '0x12345678', gas: 1n }), code)
    expect(sessions.current()).toBeUndefined()
    expect(seen).toEqual([s, undefined])
  }
})
