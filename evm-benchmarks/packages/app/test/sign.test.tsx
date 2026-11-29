import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { keccak256, toBytes } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { GrantRequest, Payload } from '@mychain/signer'
import { SignDialog, bunScript, castScript, sigError, submitPasted, toSign } from '../src/identity/SignDialog'
import { WalletPrompt } from '../src/wallets/WalletPrompt'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '')
const esc = (s: string) => renderToString(<pre>{s}</pre>).slice(5, -6)
const done = async () => {}
const noop = () => {}
const X = privateKeyToAccount(keccak256(toBytes('sign-x'))), Y = privateKeyToAccount(keccak256(toBytes('sign-y')))
const ME = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa' as const
const PHONE = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const
const ACTION = [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }]
const DOMAIN = [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }, { name: 'salt', type: 'bytes32' }]
// a name with a ' in it, so the scripts must escape it
const typedData = {
  domain: { name: "it's mine", version: '1', chainId: 1, verifyingContract: '0x1000000000000000000000000000000000000001', salt: `0x${'11'.repeat(32)}` },
  types: { Action: ACTION }, primaryType: 'Action', message: { data: '0x1234', nonce: `0x${'22'.repeat(32)}`, deadline: 2_000_000_000 },
} as const
const payload: Payload = { kind: 'typed', typedData: typedData as never }
const purpose = 'Remove 0xAaAa…AaAa from your keys'
// what the dialog shows and checks: the typed data, its JSON with EIP712Domain added (as pendingAction's json)
const pending = toSign(X.address, payload, purpose)
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

describe('the copy-and-paste wallet’s key chooser', () => {
  const r: GrantRequest = { chain: 'root', chainId: 1, contract: '0x1000000000000000000000000000000000000001', functions: ['0x12345678'], purpose: 'Remove 0xAaAa…AaAa from your keys', keys: [ME, PHONE, X.address] }
  test('lists the request’s keys, named where the app knows them, the first chosen', () => {
    const names: Record<string, string> = { [ME]: 'Laptop', [PHONE]: 'Phone' }
    const h = html(<WalletPrompt ask={{ id: 1, kind: 'choose', r, answer: noop }} name={(a) => names[a]} />)
    expect(h).toContain(`>${r.purpose}</h2>`)
    expect([...h.matchAll(/<input type="radio" name="sign-with"[^>]*value="([^"]+)"/g)].map((m) => m[1])).toEqual([ME, PHONE, X.address])
    expect(h).toMatch(new RegExp(`<input[^>]*checked=""[^>]*value="${ME}"`))
    for (const t of ['Laptop', 'Phone', short(X.address)]) expect(h).toContain(t)
    expect(h).toContain('>Continue<')
    expect(html(<WalletPrompt />)).toBe('')
  })
})

describe('an action that needs a signature', () => {
  test('the JSON is the typed data with EIP712Domain added, in its fields’ order', () => {
    expect(pending.json).toBe(JSON.stringify({ ...typedData, types: { EIP712Domain: DOMAIN, Action: ACTION } }))
    expect(pending.by).toBe(X.address)
    expect(pending.typedData).toEqual(typedData as never)
  })

  test('the dialog (the paste): titled with the purpose; the JSON, a cast and a bun script, each with Copy; Submit disabled until a signature checks', () => {
    const h = html(<WalletPrompt ask={{ id: 2, kind: 'paste', key: X.address, payload, purpose, answer: noop }} />)
    expect(h).toBe(html(<SignDialog payload={payload} by={X.address} purpose={purpose} onSubmit={done} onClose={noop} />))
    expect(h).toContain(`>${purpose}</h2>`)
    expect(h).toContain(short(X.address))
    expect(h).toContain(esc(JSON.stringify(JSON.parse(pending.json), null, 2)))
    expect(h).toContain(esc(castScript(pending.json)))
    expect(h).toContain(esc(bunScript(pending.json)))
    expect(h.match(/>Copy</g)?.length).toBe(3)
    expect(h).toMatch(/<pre[^>]*>/)
    expect(h).toMatch(/<button type="submit" disabled=""[^>]*>Submit</)
  })

  test('the scripts: exactly the shapes, the json shell-quoted', () => {
    const q = `'${pending.json.replaceAll("'", "'\\''")}'`
    expect(q).toContain("it'\\''s mine")
    expect(castScript(pending.json)).toBe(`cast wallet sign --data ${q} --interactive`)
    expect(bunScript(pending.json)).toBe(`KEY=0x… bun -e "import { privateKeyToAccount } from 'viem/accounts'; console.log(await privateKeyToAccount(process.env.KEY).signTypedData(JSON.parse(process.argv[1])))" ${q}`)
  })

  test('a pasted signature is checked locally: another key’s or a malformed one is refused; the chosen key’s passes, trimmed', async () => {
    const good = await X.signTypedData(JSON.parse(pending.json))
    expect(await sigError(pending, `  ${good}\n`)).toBe('')
    expect(await sigError(pending, '')).toBe('')
    expect(await sigError(pending, await Y.signTypedData(JSON.parse(pending.json)))).toBe(`That signature isn’t from ${short(X.address)}.`)
    expect(await sigError(pending, '0x1234')).toBe(`That signature isn’t from ${short(X.address)}.`)
  })

  test('Submit sends only a signature that checks; the chain’s refusal (expired, nonce used) is what the dialog shows', async () => {
    const good = await X.signTypedData(JSON.parse(pending.json))
    const sent: string[] = []
    const send = async (sig: string) => void sent.push(sig)
    await submitPasted(pending, ` ${good} `, send)
    expect(sent).toEqual([good])
    await expect(submitPasted(pending, await Y.signTypedData(JSON.parse(pending.json)), send)).rejects.toThrow(`That signature isn’t from ${short(X.address)}.`)
    await expect(submitPasted(pending, '', send)).rejects.toThrow('Paste the signature.')
    expect(sent.length).toBe(1)
    for (const reason of ['expired', 'nonce used']) await expect(submitPasted(pending, good, async () => { throw new Error(reason) })).rejects.toThrow(reason)
  })
})
