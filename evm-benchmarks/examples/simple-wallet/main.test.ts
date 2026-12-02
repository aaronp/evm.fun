import { expect, test } from 'bun:test'
import { WalletError } from '../../packages/signer/src'
import { localWallet } from '../../packages/wallet-local/src'
import { describe } from './describe'
import { simpleKeys } from './keys'

const a = '0x1111111111111111111111111111111111111111'
const sel = (n: number) => `0x${n.toString(16).padStart(8, '0')}` as const

test('describe of a grant lists origin, purpose, chain, contract and each selector', () => {
  const lines = describe({ origin: 'http://app.test', purpose: 'play', chain: 'mychain', chainId: 7, contract: a, keys: [a], functions: [sel(1), sel(2)] })
  const all = lines.join('\n')
  for (const s of ['http://app.test', 'play', 'mychain', a, sel(1), sel(2)]) expect(all).toContain(s)
})

test('describe of a sign request shows the inner selector and deadline', () => {
  const data = '0xdeadbeef0000'
  const typedData = { domain: {}, types: {}, primaryType: 'Action', message: { data, deadline: 1700000000 } }
  const all = describe({ purpose: 'move', payload: { kind: 'typed', typedData } }).join('\n')
  expect(all).toContain('move')
  expect(all).toContain('0xdeadbeef')
  expect(all).toContain(new Date(1700000000 * 1000).toISOString())
})

test("describe of a chain-wide grant reads as acting as this key on the chain, or every chain", () => {
  const base = { origin: 'http://app.test', purpose: 'play', chainId: 7, keys: [a] }
  const one = describe({ ...base, chain: 'mychain', contract: '*' }).join('\n')
  expect(one).toContain('act as this key on mychain')
  expect(describe({ ...base, chain: '*', contract: '*', deploy: true }).join('\n')).toContain('act as this key on every chain')
  expect(describe({ ...base, chain: '*', contract: '*', deploy: true }).join('\n')).toContain('deploy')
  expect(one).not.toContain('deploy')
})

test('describe of a transaction shows its to and selector; a deploy says so', () => {
  const tx = { chainId: 7, nonce: 3, to: a, data: '0xdeadbeef00' as const, gas: '21000' }
  const all = describe({ purpose: 'send', payload: { kind: 'transaction', tx } }).join('\n')
  for (const s of ['send', a, '0xdeadbeef', '7']) expect(all).toContain(s)
  const { to: _t, ...deploy } = tx
  const d = describe({ purpose: 'send', payload: { kind: 'transaction', tx: deploy } })
  expect(d).toContain('transaction: deploy a contract (5 bytes of init code)')
  expect(d.join('\n')).not.toContain('function') // init code has no selector
})

test('describe of a request shows its method and target', () => {
  const request = { method: 'POST', target: '/chains/mychain/submit', bodySha256: 'ab'.repeat(32), ts: '1', nonce: 'n' }
  const all = describe({ purpose: 'read', payload: { kind: 'request', request } }).join('\n')
  for (const s of ['read', 'POST /chains/mychain/submit']) expect(all).toContain(s)
})

test('the wallet generates through the vault and imports through its import form; Cancel is denied', async () => {
  const added: string[] = []
  const vault = {
    list: async () => [] as `0x${string}`[],
    resolve: async () => { throw new Error() },
    generate: async () => a,
    importKey: async (k: string) => { added.push(k); return a },
  }
  const el = () => ({ onclick: null as null | (() => void) })
  const form = { box: { hidden: true }, key: { value: '' }, error: { textContent: '' as string | null }, ok: el(), cancel: el() }
  const w = localWallet(vault, { decide: async () => 'deny', confirm: async () => false }, undefined, simpleKeys(vault, form))
  expect(w.generator?.algorithms).toEqual(['secp256k1'])
  expect(await w.generator!.generate({ algorithm: 'secp256k1' })).toEqual({ address: a })

  const p = w.store!.import()
  expect(form.box.hidden).toBe(false)
  for (const bad of ['', '0xabc']) { // a bad or empty key: the form stays open, saying so
    form.key.value = bad
    form.ok.onclick!()
    expect(form).toMatchObject({ box: { hidden: false }, error: { textContent: "That isn't a private key" } })
  }
  const pk = `0x${'ab'.repeat(32)}`
  form.key.value = ` ${pk} `
  form.ok.onclick!()
  expect(await p).toEqual({ address: a })
  expect(added).toEqual([pk])
  expect(form).toMatchObject({ box: { hidden: true }, key: { value: '' }, error: { textContent: '' } })

  const q = w.store!.import()
  form.key.value = '0xdef'
  form.cancel.onclick!()
  expect(await q.catch(e => (e as WalletError).code)).toBe('denied')
  expect(added).toEqual([pk])
  expect(form.box.hidden).toBe(true)
})

test('the wallet page builds as serve.ts builds it, from the packages\' source', async () => {
  const { bundle } = await import('./serve')
  const js = await bundle()
  expect(js.length).toBeGreaterThan(1000)
  expect(js).toContain('cf-chain v1') // the request auth the wallet builds, from @mychain/signer's source
})
