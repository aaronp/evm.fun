import { describe, expect, test } from 'bun:test'
import type { ChainRecord, ContractView } from '@evmb/workspace'
import { available, kindOf, kinds } from '../src/apps/kinds'
import type { MarketEntry } from '../src/studio/market'

const SHA = 'ab'.repeat(32)
const root: ChainRecord = { id: 'root', name: 'Root', desc: '', createdAt: 0, status: 'shared' }
const home: ChainRecord = { id: 'home', name: 'Home', desc: '', createdAt: 1, status: 'local' }
const view = (name: string, recipe: string): ContractView => ({ name, address: '0x0000000000000000000000000000000000000001', recipe, params: '', access: '0x0000000000000000000000000000000000000002' })
const builtin = (name: string, id: string) => view(name, `builtin:${id};sha256=${SHA}`)
const URL_ = 'https://m.test/market/index.json'
const entry: MarketEntry = { id: 'kv', name: 'Key-value store', type: 'Storage', version: 'v0.1', roles: ['Writer'], desc: 'A store.', source: 'KeyValueStore.sol' }
const market = { url: URL_, entries: [entry] }
const IDS = ['key-group', 'policy', 'key-entries', 'profile', 'sessions', 'token', 'onboarding', 'http-api']
const NOT_OFFERED = ['aliases', 'chain-access', 'allow-list', 'asset-token', 'swap', 'pool', 'order-book', 'settlement', 'hash-lock', 'atomic-swap']

describe('kinds', () => {
  test('every built-in kind id once, built-ins first, then the market', () => {
    const ks = kinds(market)
    expect(ks.filter((k) => k.source === 'builtin').map((k) => k.id).sort()).toEqual([...IDS].sort())
    expect(ks.map((k) => k.source)).toEqual([...IDS.map(() => 'builtin'), 'market'])
    expect(ks.at(-1)).toMatchObject({ id: 'kv', name: 'Key-value store', type: 'Storage', entry })
    for (const k of ks.filter((k) => k.source === 'builtin')) expect(k.contract).toBeDefined()
  })
  test('singles and their fixed aliases', () => {
    expect(kinds().filter((k) => k.single).map((k) => [k.id, k.alias])).toEqual([['policy', 'policy'], ['key-entries', 'keys'], ['profile', 'profile'], ['sessions', 'sessions']])
  })
  test('not-offered contracts are no kind', () => {
    const names = kinds().flatMap((k) => [k.id, k.name.toLowerCase()])
    for (const n of NOT_OFFERED) expect(names).not.toContain(n)
  })
  test('Key entries has its own View', () => {
    expect(kinds().find((k) => k.id === 'key-entries')!.View).toBeFunction()
  })
})

describe('kindOf', () => {
  test('by recipe: a built-in, a market entry; empty or unknown → undefined', () => {
    expect(kindOf(builtin('ops', 'key-group'))?.name).toBe('Key group')
    expect(kindOf(view('onboarding', ''))).toBeUndefined()
    expect(kindOf(builtin('ca', 'chain-access'))).toBeUndefined()
    const kv = view('kv', `market:${URL_}#kv@v0.1;contract=KeyValueStore;sha256=${SHA}`)
    expect(kindOf(kv, market)?.entry).toBe(entry)
    expect(kindOf(kv)).toBeUndefined()
    expect(kindOf(kv, { url: 'https://other.test/index.json', entries: [entry] })).toBeUndefined()
  })
})

describe('available', () => {
  test('hides an installed single, keeps Key group and Token', () => {
    const ids = available(root, [builtin('keys', 'key-entries'), builtin('admins', 'key-group'), builtin('tok', 'token')]).map((k) => k.id)
    expect(ids).not.toContain('key-entries')
    expect(ids).toEqual(expect.arrayContaining(['key-group', 'token', 'policy', 'onboarding']))
  })
  test('off root: no Onboarding, and its can() says why', () => {
    expect(available(home, []).map((k) => k.id)).not.toContain('onboarding')
    expect(kinds().find((k) => k.id === 'onboarding')!.can!(home)).toBe('Onboarding can only be installed on Root.')
    expect(kinds().find((k) => k.id === 'onboarding')!.can!(root)).toBeUndefined()
  })
  test('local chains: no Profile or Sessions, and can() says why', () => {
    for (const id of ['profile', 'sessions']) {
      expect(available(home, []).map((k) => k.id)).not.toContain(id)
      expect(kinds().find((k) => k.id === id)!.can!(home)).toBe('Identity needs a cloud chain.')
      expect(kinds().find((k) => k.id === id)!.can!(root)).toBeUndefined()
    }
  })
  test('market entries are available too', () => {
    expect(available(home, [], market).at(-1)?.id).toBe('kv')
  })
})
