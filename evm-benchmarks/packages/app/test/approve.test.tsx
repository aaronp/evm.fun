import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { Abi } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { browserWallet } from '../src/wallets/wallets'
import { SignInNeeded, abiHash, type ContractView, type SessionRequest } from '@evmb/workspace'
import { ApproveForm, identityChains, identityRead, type Loaded } from '../src/identity/ApprovePage'
import { NOT_HELD, approve, candidates, durations, receive, refusal, reply, ttlLabel, type Inbox } from '../src/identity/approve'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const SITE = 'http://localhost:5180'
const KEY = '0xcccccccccccccccccccccccccccccccccccccccc' as const
const KV = '0xdddddddddddddddddddddddddddddddddddddddd' as const
const OTHER = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee' as const
const fn = (name: string, type = 'string'): Abi[number] => ({ type: 'function', name, inputs: [{ name: 'k', type }], outputs: [], stateMutability: 'nonpayable' })
const KV_ABI: Abi = [fn('set'), fn('get')]
const req = (o: Partial<SessionRequest> = {}): SessionRequest =>
  ({ type: 'evmb:session-request', v: 1, id: 'r1', key: KEY, want: { name: 'OpenKeyValueStore', abiHash: abiHash(KV_ABI), market: 'open-kv' }, ttl: 3600, ...o })
const opener = {}
const empty = (): Inbox => ({ seen: new Set() })
const ev = (data: unknown, source: unknown = opener, origin = SITE) => ({ source, origin, data })
const contract = (name: string, address: `0x${string}`): ContractView => ({ name, address, recipe: '', params: '', access: OTHER, meta: {} })
const got = (): Inbox => receive(empty(), ev(req()), opener)

describe('the request', () => {
  test('taken only from the opener, well formed, once per id; records the origin', () => {
    const box = got()
    expect(box.origin).toBe(SITE)
    expect(box.request?.id).toBe('r1')
    const fresh = empty()
    expect(receive(fresh, ev(req(), {}), opener)).toBe(fresh) // another window
    expect(receive(fresh, ev(req(), null), null)).toBe(fresh) // no opener at all
    expect(receive(fresh, ev({ ...req(), v: 2 }), opener)).toBe(fresh)
    expect(receive(fresh, ev('hello'), opener)).toBe(fresh)
    // only http(s) origins: an opaque or other-scheme origin can't be replied to or bound
    for (const o of ['null', 'file://', 'chrome-extension://x', 'http://localhost:5180/', 'javascript:x']) expect(receive(fresh, ev(req(), opener, o), opener)).toBe(fresh)
    expect(receive(fresh, ev(req(), opener, 'http://localhost:5180'), opener).origin).toBe('http://localhost:5180')
    expect(receive(fresh, ev(req(), opener, 'https://welive.here'), opener).origin).toBe('https://welive.here')
    // the same id again, even from another origin: ignored
    const again = receive(box, ev(req({ key: OTHER }), opener, 'http://evil.test'), opener)
    expect(again.origin).toBe(SITE)
    expect(again.request?.key).toBe(KEY)
    // a second, distinct request: ignored too
    const second = receive(box, ev(req({ id: 'r2', key: OTHER }), opener, 'http://evil.test'), opener)
    expect(second.origin).toBe(SITE)
    expect(second.request?.id).toBe('r1')
  })

  test('replies go to the recorded origin only, never *', () => {
    const r = reply(got(), { node: 'http://w', chain: 'c1', contract: KV, expiry: 99, chainWrite: true })
    expect(r).toEqual({ targetOrigin: SITE, message: { type: 'evmb:session', v: 1, id: 'r1', node: 'http://w', chain: 'c1', contract: KV, expiry: 99, chainWrite: true } })
    expect(refusal(got(), 'Refused.')).toEqual({ targetOrigin: SITE, message: { type: 'evmb:session-refused', v: 1, id: 'r1', reason: 'Refused.' } })
    expect(() => refusal(empty(), 'x')).toThrow('no request')
  })
})

describe('choices', () => {
  test('durations: the smallest ≥ ttl, capped at 30 days', () => {
    expect(durations(3600).map((d) => d.label)).toEqual(['1 hour', '1 day', '7 days', '30 days'])
    const def = (ttl: number) => durations(ttl).find((d) => d.default)?.label
    expect(def(3600)).toBe('1 hour')
    expect(def(2 * 86400)).toBe('7 days')
    expect(def(90 * 86400)).toBe('30 days')
    expect(durations(90 * 86400).filter((d) => d.default).length).toBe(1)
    expect([ttlLabel(3600), ttlLabel(2 * 86400), ttlLabel(90)]).toEqual(['1 hour', '2 days', '90 seconds'])
  })

  test('candidates: only contracts whose ABI hash matches', () => {
    const abis: Record<string, Abi> = { [KV]: [fn('get'), fn('set')], [OTHER]: [fn('set'), fn('get', 'uint256')] }
    const cs = [contract('kv', KV), contract('other', OTHER), contract('unknown', '0x1111111111111111111111111111111111111111')]
    expect(candidates(req().want, cs, (c) => abis[c.address]).map((c) => c.name)).toEqual(['kv'])
  })

  test('candidates: the chain\'s identity contracts are never offered, even when the hash matches', () => {
    const cs = ['me', 'profile', 'sessions', 'kv'].map((n, i) => contract(n, `0x${String(i + 1).repeat(40)}` as `0x${string}`))
    expect(candidates(req().want, cs, () => KV_ABI).map((c) => c.name)).toEqual(['kv'])
  })
})

describe('approve', () => {
  const choice = { chain: 'c1', node: 'http://w', contract: async () => KV, read: true, write: false, chainWrite: true, seconds: 3600 }
  test('approves through this browser’s wallet, remembers the site, then posts the session to the origin', async () => {
    const calls: unknown[] = [], posts: unknown[] = [], sites: string[] = []
    await approve(got(), choice, { approveSession: async (...a) => void calls.push(a), remember: (o) => void sites.push(o), post: (r) => void posts.push(r), now: () => 1_000_000 })
    expect(calls).toEqual([['c1', { key: KEY, origin: SITE, expiry: 4600, chainWrite: true, grants: [{ target: KV, read: true, write: false }] }, 'this-browser']]) // signed through this browser's wallet, by id
    expect(sites).toEqual([SITE])
    expect(posts).toEqual([{ targetOrigin: SITE, message: { type: 'evmb:session', v: 1, id: 'r1', node: 'http://w', chain: 'c1', contract: KV, expiry: 4600, chainWrite: true } }])
  })

  test('a revert (key belongs to another site) rejects with it and posts nothing', async () => {
    const posts: unknown[] = [], sites: string[] = []
    const run = approve(got(), choice, { approveSession: async () => { throw new Error('key belongs to another site') }, remember: (o) => void sites.push(o), post: (r) => void posts.push(r), now: () => 0 })
    await expect(run).rejects.toThrow('key belongs to another site')
    expect(posts).toEqual([])
    expect(sites).toEqual([])
    // a failed deploy: no approve either
    let approved = false
    await approve(got(), { ...choice, contract: async () => { throw new Error('compile failed') } }, { approveSession: async () => { approved = true }, remember: noop, post: (r) => void posts.push(r), now: () => 0 }).catch(noop)
    expect(approved).toBe(false)
    expect(posts).toEqual([])
  })

  test('signed with this browser’s key: a chain whose identity it holds a key of approves; one it doesn’t is refused (not-found, nothing sent), nothing posted', async () => {
    const me = privateKeyToAccount(generatePrivateKey())
    const keys = { list: async () => [me.address], resolve: async () => ({ withSigner: <A,>(f: (a: typeof me) => Promise<A>) => f(me) }) }
    const wallet = browserWallet(keys, undefined, () => me.address)
    // as the workspace does: a grant from the wallet ApprovePage passes, over the chain's identity keys
    const signedBy = (identity: `0x${string}`[]) => async () => {
      const g = await wallet.grant({ chain: 'c1', chainId: 1, contract: KV, functions: ['0x12345678'], purpose: 'Approve a session', keys: identity })
      expect(g.key.address).toBe(me.address)
    }
    const posts: unknown[] = [], sites: string[] = []
    await approve(got(), choice, { approveSession: signedBy([OTHER, me.address]), remember: (o) => void sites.push(o), post: (r) => void posts.push(r), now: () => 0 })
    expect(posts.length).toBe(1)
    posts.length = 0
    sites.length = 0
    const run = approve(got(), choice, { approveSession: signedBy([OTHER]), remember: (o) => void sites.push(o), post: (r) => void posts.push(r), now: () => 0 })
    await expect(run).rejects.toThrow('This browser doesn’t hold a key in this chain’s identity.')
    expect(NOT_HELD).toBe('This browser doesn’t hold a key in this chain’s identity.')
    expect(posts).toEqual([])
    expect(sites).toEqual([])
  })
})

describe('identityChains', () => {
  test('every chain whose identity is on, root and local included, oldest first', async () => {
    const rec = (id: string, status: string, createdAt: number) => ({ id, name: id.toUpperCase(), desc: '', createdAt, status })
    const on: Record<string, boolean> = { root: true, loc: true, dep: true, off: false }
    const ws = {
      chains: () => [rec('dep', 'deployed', 3), rec('loc', 'local', 2), rec('off', 'shared', 4), rec('root', 'shared', 1), rec('bad', 'unfinished', 5)],
      identity: async (id: string) => { if (id === 'bad') throw new Error('nope'); return { on: on[id] } },
    }
    expect(await identityChains(ws as never)).toEqual([{ id: 'root', name: 'ROOT' }, { id: 'loc', name: 'LOC', local: true }, { id: 'dep', name: 'DEP' }])
  })
})

describe('the approval page', () => {
  const loaded = (o: Partial<Loaded> = {}): Loaded => ({ options: [contract('kv', KV)], member: false, ...o })
  const form = (o: Partial<Parameters<typeof ApproveForm>[0]> = {}) =>
    html(<ApproveForm request={req()} origin={SITE} chains={[{ id: 'c1', name: 'Ledger' }, { id: 'c2', name: 'Notes' }]} chain="c1" loaded={loaded()} deployName="Open key–value store"
      onChain={noop} onApprove={noop} onRefuse={noop} {...o} />)

  test('a local chain picked: Works after you deploy. under the picker (sites reach chains through the server)', () => {
    const chains = [{ id: 'c1', name: 'Ledger', local: true }, { id: 'c2', name: 'Notes' }]
    expect(form({ chains, chain: 'c1' })).toContain('Works after you deploy.')
    expect(form({ chains, chain: 'c1' })).not.toContain('set up identity there')
    expect(form({ chains, chain: 'c2' })).not.toContain('Works after you deploy')
  })

  test('a chains read stopped for sign-in: the notice with Sign in, not "no identity"', () => {
    expect(() => identityRead(new SignInNeeded())).toThrow(SignInNeeded)
    expect(identityRead(new Error('Not set up'))).toBeNull()
    const h = form({ chains: undefined, chain: undefined, loaded: undefined, stopped: new SignInNeeded().message })
    expect(h).toContain('Sign in to read.')
    expect(h).toContain('>Sign in<')
    expect(h).not.toContain('None of your chains')
  })

  test('waiting', () => {
    const h = html(<ApproveForm onChain={noop} onApprove={noop} onRefuse={noop} />)
    expect(h).toContain('Waiting for a request…')
    expect(h).not.toContain('>Approve<')
  })

  test('a request: the site, key, want and ttl; chains, contracts, permissions, durations, Approve and Refuse', () => {
    const h = form()
    for (const t of [SITE, '0xcccc…cccc', 'OpenKeyValueStore', '1 hour', '>Ledger<', '>Notes<', 'kv', '0xdddd…dddd', 'Deploy a new Open key–value store',
      'Read', 'Write', 'chain-write', '1 day', '7 days', '30 days', '>Approve<', '>Refuse<']) expect(h).toContain(t)
    expect(h.match(/type="checkbox" checked=""/g)?.length).toBe(3) // read, write and chain-write start on
    expect(h).toMatch(/type="radio" name="contract" checked=""[^>]*\/>Deploy a new Open key–value store/) // a new one, not an existing contract
    expect(h).not.toMatch(/type="radio" name="contract" checked=""[^>]*\/>kv/)
    expect(h).toMatch(/type="radio" name="duration" checked=""[^>]*\/>1 hour/)
    expect(h).not.toMatch(/<button[^>]*disabled[^>]*>Approve</)
    expect(h).not.toContain('already a member')
  })

  test('an existing contract is offered by its label (plan 42)', () => {
    expect(form({ loaded: loaded({ options: [{ ...contract('kv', KV), meta: { label: 'Notes' } }] }) })).toMatch(/name="contract"[^>]*\/>Notes </)
  })

  test('no match: deploy is the choice; no market entry either: nothing to approve', () => {
    expect(form({ loaded: loaded({ options: [] }) })).toMatch(/name="contract" checked=""[^>]*\/>Deploy a new Open key–value store/)
    const none = form({ loaded: loaded({ options: [] }), deployName: undefined })
    expect(none).toContain('No contract on this chain matches OpenKeyValueStore.')
    expect(none).toMatch(/<button[^>]*disabled[^>]*>Approve</)
    expect(form({ loaded: loaded({ options: [] }) })).not.toContain('kv<')
  })

  test('only existing contracts match: none is chosen until clicked, so Approve waits', () => {
    const h = form({ deployName: undefined })
    expect(h).toContain('kv')
    expect(h).not.toMatch(/name="contract" checked=""/)
    expect(h).toMatch(/<button[^>]*disabled[^>]*>Approve</)
  })

  test('the chains\' read cancelled: Cancelled. and Try again, not "None of your chains"', () => {
    const h = form({ chains: undefined, chain: undefined, loaded: undefined, onRetry: noop })
    expect(h).toContain('Cancelled.')
    expect(h).toContain('>Try again<')
    expect(h).not.toContain('None of your chains')
  })

  test('no chain with identity; still reading', () => {
    expect(form({ chains: [], chain: undefined, loaded: undefined })).toContain('None of your chains has identity set up.')
    expect(form({ chains: undefined, chain: undefined, loaded: undefined })).toContain('Reading your chains…')
    expect(form({ loaded: undefined })).toContain('Reading contracts…')
  })

  test('the key is already a member: a warning', () => {
    expect(form({ loaded: loaded({ member: true }) })).toContain('This key is already a member of this chain')
  })

  test('a failed approve shows its reason inline', () => {
    const h = form({ error: 'key belongs to another site' })
    expect(h).toMatch(/role="alert"[^>]*>key belongs to another site</)
    expect(form({ busy: true })).toMatch(/<button[^>]*disabled[^>]*>Refuse</)
  })
})
