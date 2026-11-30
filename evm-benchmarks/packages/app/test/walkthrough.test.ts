import { describe, expect, test } from 'bun:test'
import type { Workspace } from '@evmb/workspace'
import type { Wallets } from '@mychain/signer'
import { advance, parseAuto } from '../src/walkthrough/engine'
import { rootMovesToAWallet as w } from '../src/walkthrough/rootMovesToAWallet'
import { keyGroupsAcrossWallets as kg } from '../src/walkthrough/keyGroupsAcrossWallets'

const ROOT = '0x1111111111111111111111111111111111111111'
const MINE = '0x2222222222222222222222222222222222222222'
const SIMPLE = '0x3333333333333333333333333333333333333333'
const key = (k: string, walletId = '') => ({ key: k, algorithm: 'secp256k1', name: '', signingUrl: walletId, walletId, addedAt: 0, registered: true })
type Code = { hash: string; issuer: string; grants: { chainId: string }[] }

/** A world the checks read: root's `me`, this browser's keys, the codes and the chain list. */
function world() {
  const o = { me: [key(ROOT)], held: [] as string[], codes: [] as Code[], chains: [] as { id: string; status: string }[], app: undefined as string | undefined }
  const ws = {
    identity: async (id: string) => (id === 'root' ? { keyGroup: '0x', profile: '0x', sessions: '0x', on: false, keys: o.me } : null),
    walletOf: (k: { walletId: string }) => k.walletId || 'this-browser',
    codes: async () => o.codes,
    chains: () => o.chains,
  } as unknown as Workspace
  const wallets = {
    get: (id: string) => (id === 'this-browser' ? { ok: true, label: 'This browser', wallet: { keys: async () => o.held.map((address) => ({ address })) } } : { ok: false, reason: 'not-found' }),
    list: () => [],
  } as unknown as Wallets
  const state: Record<string, string> = {}
  const check = (id: string) => w.steps.find((s) => s.id === id)!.check({ ws, wallets, me: o.app as `0x${string}` | undefined, state })
  return { o, state, check }
}

describe('engine', () => {
  test('advance moves only on pass, and not past the last step', () => {
    expect(advance(w, 0, { pass: false })).toBe(0)
    expect(advance(w, 0, { pass: true })).toBe(1)
    expect(advance(w, w.steps.length - 1, { pass: true })).toBe(w.steps.length - 1)
  })
  test('parseAuto', () => {
    expect(parseAuto('5s')).toBe(5000)
    expect(parseAuto('1500ms')).toBe(1500)
    expect(parseAuto('3')).toBe(3000)
    expect(parseAuto('off')).toBeNull()
    expect(parseAuto('0')).toBeNull()
    expect(parseAuto('soon')).toBeUndefined()
    expect(parseAuto(null)).toBeUndefined()
  })
})

describe('Root moves to a wallet', () => {
  test('six steps in order', () => {
    expect(w.id).toBe('root-moves-to-a-wallet')
    expect(w.title).toBe('Root moves to a wallet')
    expect(w.steps.map((s) => s.id)).toEqual(['import-root', 'add-browser-key', 'add-simple-wallet-key', 'issue-code', 'remove-root', 'create-chain'])
  })

  test('1: imports the ROOT key in Wallets → This browser, not the profile menu', () => {
    const step = w.steps[0]!
    expect(step.text).toContain('Wallets → This browser → Import…')
    expect(step.text).not.toContain('profile menu')
    expect(step.go).toBe('wallets')
  })

  test('1: fails until this browser holds a key root lists; records it', async () => {
    const { o, state, check } = world()
    o.held = [MINE]
    expect((await check('import-root')).pass).toBe(false)
    o.held = [MINE, ROOT.toUpperCase().replace('0X', '0x')]
    expect((await check('import-root')).pass).toBe(true)
    expect(state.root?.toLowerCase()).toBe(ROOT)
  })

  test('2: fails while only the ROOT key is this browser’s; passes on this browser’s own key, recorded with or without an id', async () => {
    const { o, state, check } = world()
    state.root = ROOT
    o.held = [ROOT, MINE]
    expect((await check('add-browser-key')).pass).toBe(false)
    o.me = [key(ROOT), key(MINE, 'manual')]
    expect((await check('add-browser-key')).pass).toBe(false)
    o.me = [key(ROOT), key(MINE, 'this-browser')]
    expect((await check('add-browser-key')).pass).toBe(true)
    o.me = [key(ROOT), key(MINE)]
    expect((await check('add-browser-key')).pass).toBe(true)
    delete state.root
    expect((await check('add-browser-key')).pass).toBe(false)
  })

  test('2: a key root lists as this browser’s but this browser doesn’t hold (pasted) fails', async () => {
    const { o, state, check } = world()
    state.root = ROOT
    o.held = [ROOT]
    o.me = [key(ROOT), key(MINE)]
    expect(await check('add-browser-key')).toEqual({ pass: false, why: 'Root lists no key this browser holds besides the ROOT key.' })
    o.held = [ROOT, MINE]
    expect((await check('add-browser-key')).pass).toBe(true)
  })

  test('2: a held key while the app still uses the ROOT key fails, saying to switch; passes once switched', async () => {
    const { o, state, check } = world()
    state.root = ROOT
    o.held = [ROOT, MINE]
    o.me = [key(ROOT), key(MINE)]
    o.app = ROOT
    const r = await check('add-browser-key')
    expect(r.pass).toBe(false)
    expect(r.why).toContain('the app still uses the ROOT key. Switch the app to')
    o.app = MINE
    expect(await check('add-browser-key')).toEqual({ pass: true, why: 'Root lists 0x2222…2222 from this browser.' })
  })

  test('3: passes once root lists a simple-wallet key', async () => {
    const { o, check } = world()
    expect((await check('add-simple-wallet-key')).pass).toBe(false)
    o.me = [key(ROOT), key(SIMPLE, 'simple-wallet')]
    expect((await check('add-simple-wallet-key')).pass).toBe(true)
  })

  test('4: fails on codes from before the step opened or by another key; passes on a new code by the simple wallet’s key', async () => {
    const { o, state, check } = world()
    o.me = [key(ROOT), key(MINE, 'this-browser'), key(SIMPLE, 'simple-wallet')]
    o.codes = [{ hash: '0xold', issuer: SIMPLE, grants: [] }]
    expect((await check('issue-code')).pass).toBe(false) // opens the step: the old code is snapshotted
    o.codes = [{ hash: '0xroot', issuer: ROOT, grants: [] }, ...o.codes]
    expect((await check('issue-code')).pass).toBe(false)
    o.codes = [{ hash: '0xnew', issuer: SIMPLE, grants: [] }, ...o.codes]
    expect((await check('issue-code')).pass).toBe(true)
    expect(state.code).toBe('0xnew')
  })

  test('5: passes once the ROOT key is gone from root’s me', async () => {
    const { o, state, check } = world()
    state.root = ROOT
    expect((await check('remove-root')).pass).toBe(false)
    o.me = [key(MINE, 'this-browser'), key(SIMPLE, 'simple-wallet')]
    expect((await check('remove-root')).pass).toBe(true)
  })

  test('6: passes once a deployed chain on the list was granted by step 4’s code', async () => {
    const { o, state, check } = world()
    state.code = '0xnew'
    o.codes = [{ hash: '0xnew', issuer: SIMPLE, grants: [] }, { hash: '0xold', issuer: SIMPLE, grants: [{ chainId: 'c1' }] }]
    o.chains = [{ id: 'c1', status: 'deployed' }]
    expect((await check('create-chain')).pass).toBe(false)
    o.codes[0]!.grants = [{ chainId: 'c2' }]
    expect((await check('create-chain')).pass).toBe(false) // granted, but not on this list
    o.chains.push({ id: 'c2', status: 'unfinished' })
    expect((await check('create-chain')).pass).toBe(false) // on the list, but not deployed
    o.chains[1]!.status = 'deployed'
    expect((await check('create-chain')).pass).toBe(true)
  })

  test('a check whose read fails says why and fails', async () => {
    const r = await w.steps[2]!.check({ ws: { identity: async () => { throw new Error('refused') } } as unknown as Workspace, wallets: {} as Wallets, state: {} })
    expect(r).toEqual({ pass: false, why: 'Couldn’t read root: refused' })
  })

  test('a cancelled passphrase prompt rejects (so the ribbon stops re-checking) rather than failing the step', async () => {
    const ws = { identity: async () => { throw new Error('cancelled') } } as unknown as Workspace
    await expect(w.steps[2]!.check({ ws, wallets: {} as Wallets, state: {} })).rejects.toThrow('cancelled')
  })
})

describe('Key groups across wallets', () => {
  const ME = '0x9999999999999999999999999999999999999999', G = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', OLD = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
  const PASTED = '0x4444444444444444444444444444444444444444'
  type G = { name: string; address: string; keys: ReturnType<typeof key>[] }
  function groups() {
    const o = { groups: [{ name: 'me', address: ME, keys: [key(MINE)] }] as G[], asked: [] as string[] }
    const ws = {
      keyGroups: async (id: string) => { o.asked.push(id); return o.groups.map((g) => ({ ...g, keys: [...g.keys] })) },
      walletOf: (k: { walletId: string }) => k.walletId || 'this-browser',
    } as unknown as Workspace
    const state: Record<string, string> = {}
    const check = (id: string) => kg.steps.find((s) => s.id === id)!.check({ ws, wallets: {} as Wallets, state })
    return { o, state, check }
  }

  test('four steps in order, each opening the Key groups card', () => {
    expect(kg.id).toBe('key-groups-across-wallets')
    expect(kg.title).toBe('Key groups across wallets')
    expect(kg.steps.map((s) => s.id)).toEqual(['create-group', 'add-simple-wallet-key', 'add-pasted-key', 'remove-browser-key'])
    expect(kg.steps.every((s) => s.go === 'key-groups')).toBe(true)
  })

  test('1: fails on me and on groups from before the step opened or without a This browser key; records a new one', async () => {
    const { o, state, check } = groups()
    o.groups.push({ name: 'old', address: OLD, keys: [key(MINE)] })
    expect((await check('create-group')).pass).toBe(false) // opens the step: me and old are snapshotted
    o.groups.push({ name: 'team', address: G, keys: [key(SIMPLE, 'simple-wallet')] })
    expect((await check('create-group')).pass).toBe(false)
    o.groups[2]!.keys.push(key(MINE, 'this-browser'))
    expect((await check('create-group')).pass).toBe(true)
    expect(state.group).toBe(G)
    expect(state.browserKey).toBe(MINE)
    expect(o.asked.every((id) => id === 'root')).toBe(true)
  })

  test('2: passes once that group has a simple-wallet key', async () => {
    const { o, state, check } = groups()
    expect((await check('add-simple-wallet-key')).pass).toBe(false) // nothing recorded
    state.group = G
    o.groups.push({ name: 'team', address: G, keys: [key(MINE)] })
    o.groups[0]!.keys.push(key(SIMPLE, 'simple-wallet')) // in me, not the group
    expect((await check('add-simple-wallet-key')).pass).toBe(false)
    o.groups[1]!.keys.push(key(SIMPLE, 'simple-wallet'))
    expect((await check('add-simple-wallet-key')).pass).toBe(true)
  })

  test('3: passes once that group has a pasted (manual) key', async () => {
    const { o, state, check } = groups()
    state.group = G
    o.groups.push({ name: 'team', address: G, keys: [key(MINE), key(SIMPLE, 'simple-wallet')] })
    expect((await check('add-pasted-key')).pass).toBe(false)
    o.groups[1]!.keys.push(key(PASTED, 'manual'))
    expect((await check('add-pasted-key')).pass).toBe(true)
  })

  test('4: fails while step 1’s key is still in the group (read fresh); passes once it is gone', async () => {
    const { o, state, check } = groups()
    state.group = G
    state.browserKey = MINE
    o.groups.push({ name: 'team', address: G, keys: [key(MINE, 'this-browser'), key(SIMPLE, 'simple-wallet')] })
    expect((await check('remove-browser-key')).pass).toBe(false)
    o.groups[1]!.keys = [key(SIMPLE, 'simple-wallet'), key(PASTED, 'manual')]
    expect((await check('remove-browser-key')).pass).toBe(true)
    delete state.browserKey
    expect((await check('remove-browser-key')).pass).toBe(false)
  })

  test('a group no longer listed fails, and a cancelled prompt rejects', async () => {
    const { state, check } = groups()
    state.group = G
    state.browserKey = MINE
    expect((await check('remove-browser-key')).pass).toBe(false)
    const ws = { keyGroups: async () => { throw new Error('cancelled') } } as unknown as Workspace
    await expect(kg.steps[1]!.check({ ws, wallets: {} as Wallets, state })).rejects.toThrow('cancelled')
  })
})
