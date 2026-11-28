import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { keccak256, toBytes } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { IdentityView, PendingAction, SessionView } from '@evmb/workspace'
import { ChainKeysCard } from '../src/identity/IdentityCard'
import { SessionsCard } from '../src/identity/SessionsCard'
import { SignDialog, bunScript, castScript, isPending, settle, sigError, signers, submitPasted } from '../src/identity/SignDialog'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '')
const esc = (s: string) => renderToString(<pre>{s}</pre>).slice(5, -6)
const done = async () => {}
const noop = () => {}
const X = privateKeyToAccount(keccak256(toBytes('sign-x'))), Y = privateKeyToAccount(keccak256(toBytes('sign-y')))
const ME = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa' as const
const PHONE = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const
const ident = (keys: `0x${string}`[]): IdentityView => ({
  keyGroup: '0x1000000000000000000000000000000000000001', profile: '0x1000000000000000000000000000000000000002', sessions: '0x1000000000000000000000000000000000000003', on: true,
  keys: keys.map((key, i) => ({ key, algorithm: 'secp256k1', name: ['Laptop', 'Phone', 'Outside'][i]!, signingUrl: '', addedAt: 0 })),
})
const ACTION = [{ name: 'data', type: 'bytes' }, { name: 'nonce', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }]
const DOMAIN = [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }, { name: 'salt', type: 'bytes32' }]
// a name with a ' in it, so the scripts must escape it
const typedData = {
  domain: { name: "it's mine", version: '1', chainId: 1, verifyingContract: '0x1000000000000000000000000000000000000001', salt: `0x${'11'.repeat(32)}` },
  types: { Action: ACTION }, primaryType: 'Action', message: { data: '0x1234', nonce: `0x${'22'.repeat(32)}`, deadline: 2_000_000_000 },
} as const
const pending: PendingAction = {
  chain: 'root', by: X.address, purpose: `Remove 0xAaAa…AaAa from your keys`, to: '0x1000000000000000000000000000000000000001',
  typedData, json: JSON.stringify({ ...typedData, types: { EIP712Domain: DOMAIN, Action: ACTION } }),
}
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

describe('Sign with', () => {
  const keys = ident([ME, PHONE, X.address]).keys
  test('held keys first (this browser’s own first), then the others only when the chain’s admin is its me group', () => {
    expect(signers(keys, [PHONE, ME], ME, true).map((k) => [k.key, k.held])).toEqual([[ME, true], [PHONE, true], [X.address, false]])
    expect(signers(keys, [PHONE, ME], ME, false).map((k) => k.key)).toEqual([ME, PHONE])
    expect(signers(keys, [], ME).map((k) => k.key)).toEqual([ME])
    expect(signers(keys, [], undefined, true).map((k) => k.key)).toEqual([ME, PHONE, X.address])
  })

  test('the keys card lists them; without groupAdmin, only held keys; one option: no choice shown', () => {
    const card = (o: object) => html(<ChainKeysCard chain="root" identity={ident([ME, PHONE, X.address])} me={ME} held={[ME, PHONE]} onAdd={done} onRemove={done} onSubmitSigned={done} {...o} />)
    const all = card({ groupAdmin: true })
    expect(all).toContain('Sign with')
    expect([...all.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1])).toEqual([ME, PHONE, X.address])
    expect(all).toContain(`Outside · ${short(X.address)} · sign outside`)
    expect([...card({ groupAdmin: false }).matchAll(/<option value="([^"]+)"/g)].map((m) => m[1])).toEqual([ME, PHONE])
    expect(card({ held: [ME], groupAdmin: false })).not.toContain('Sign with')
    // no way to send a pasted signature: unheld keys aren't offered
    expect(card({ groupAdmin: true, onSubmitSigned: undefined })).not.toContain(short(X.address) + ' · sign outside')
  })

  test('a browser holding none of the keys can still act on a group-admin chain, signing outside', () => {
    const h = html(<ChainKeysCard chain="root" identity={ident([PHONE, X.address])} me={ME} groupAdmin onAdd={done} onRemove={done} onSubmitSigned={done} />)
    expect(h).toContain('>Add key<')
    expect(h.match(/>Remove</g)?.length).toBe(2)
    expect(html(<ChainKeysCard chain="root" identity={ident([PHONE, X.address])} me={ME} onAdd={done} onRemove={done} onSubmitSigned={done} />)).not.toContain('>Remove<')
  })

  test('the sessions card: Sign with and Revoke for its signers, none: no Revoke', () => {
    const s: SessionView = { key: PHONE, siteHash: '0x00', expiry: 0, chainWrite: false, grants: [], approvedBy: ME, approvedAt: 0, revoked: false }
    const h = html(<SessionsCard sessions={[s]} sites={[]} now={0} signers={signers(ident([ME, X.address]).keys, [ME], ME, true)} onRevoke={done} onSubmitSigned={done} />)
    expect(h).toContain('Sign with')
    expect(h).toContain('>Revoke<')
    expect(html(<SessionsCard sessions={[s]} sites={[]} now={0} signers={[]} onRevoke={done} />)).not.toContain('>Revoke<')
  })
})

describe('an action that needs a signature', () => {
  test('isPending: a PendingAction is; an IdentityView (Set up identity’s result), undefined or null isn’t', () => {
    expect(isPending(pending)).toBe(true)
    expect(isPending(ident([ME]))).toBe(false)
    expect(isPending(undefined)).toBe(false)
    expect(isPending(null)).toBe(false)
  })

  test('a PendingAction opens the dialog; a held key’s (nothing returned) just finishes, as today', async () => {
    const opened: PendingAction[] = []
    let finished = 0
    await settle(Promise.resolve(pending), (p) => void opened.push(p), () => void finished++)
    expect(opened).toEqual([pending])
    expect(finished).toBe(0)
    await settle(Promise.resolve(), (p) => void opened.push(p), () => void finished++)
    expect(opened.length).toBe(1)
    expect(finished).toBe(1)
    await expect(settle(Promise.reject(new Error('last key')), noop)).rejects.toThrow('last key')
  })

  test('the dialog: titled with the purpose; the JSON, a cast and a bun script, each with Copy; Submit disabled until a signature checks', () => {
    const h = html(<SignDialog action={pending} onSubmit={done} onClose={noop} />)
    expect(h).toContain(`>${pending.purpose}</h2>`)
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
