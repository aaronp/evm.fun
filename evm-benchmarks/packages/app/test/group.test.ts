import { describe, expect, test } from 'bun:test'
import type { ContractView } from '@evmb/workspace'
import { groupApps, iconOf, labelOf, place } from '../src/apps/group'
import { kindOf } from '../src/apps/kinds'
import type { MarketEntry } from '../src/studio/market'

const SHA = 'ab'.repeat(32)
const URL_ = 'https://m.test/market/index.json'
const view = (name: string, recipe: string): ContractView => ({ name, address: '0x0000000000000000000000000000000000000001', recipe, params: '', access: '0x0000000000000000000000000000000000000002', meta: {} })
const builtin = (name: string, id: string) => view(name, `builtin:${id};sha256=${SHA}`)
const kv: MarketEntry = { id: 'kv', name: 'Key-value store', type: 'Storage', version: 'v0.1', roles: [], desc: '', source: 'KeyValueStore.sol' }
const things: MarketEntry = { ...kv, id: 'things', name: 'Things' }
const tokenish: MarketEntry = { ...kv, id: 'token', name: 'Coin' }
const keysish: MarketEntry = { ...kv, id: 'keys', name: 'Lock' }
const market = { url: URL_, entries: [kv, things, tokenish, keysish] }
const fromMarket = (name: string, id: string) => view(name, `market:${URL_}#${id}@v0.1;contract=C;sha256=${SHA}`)
// Review Focus 1: two key groups, a token, an unknown contract, plus singles
const chain = [builtin('keys', 'key-entries'), builtin('admins', 'key-group'), builtin('policy', 'policy'), builtin('tok', 'token'), view('bench', ''), builtin('ops', 'key-group')]
const card = (e: ReturnType<typeof groupApps>[number]) => ('single' in e ? [e.app] : [e.app, e.title, e.count])

describe('groupApps', () => {
  test('singles by alias; multi kinds and unknown recipes as one collection each, in first-installed order', () => {
    expect(groupApps(chain).map(card)).toEqual([
      ['keys'], ['key-group', 'Key groups', '2 groups'], ['policy'], ['token', 'Tokens', '1 token'], ['other', 'Other contracts', '1 contract'],
    ])
    const groups = groupApps(chain).find((e) => e.app === 'key-group')!
    expect('collection' in groups && groups.collection.map((c) => c.name)).toEqual(['admins', 'ops'])
  })
  test('APIs; a market kind: <name>s unless it ends in s, counted in contracts; unresolved market → Other', () => {
    const list = [builtin('a', 'http-api'), fromMarket('s1', 'kv'), fromMarket('s2', 'kv'), fromMarket('t', 'things')]
    expect(groupApps(list, market).map(card)).toEqual([['http-api', 'APIs', '1 API'], ['market:kv', 'Key-value stores', '2 contracts'], ['market:things', 'Things', '1 contract']])
    expect(groupApps(list).map(card)).toEqual([['http-api', 'APIs', '1 API'], ['other', 'Other contracts', '3 contracts']])
  })
  test('market ids are namespaced: an entry with id token or keys never merges with a built-in or a single', () => {
    const list = [builtin('tok', 'token'), fromMarket('c', 'token'), builtin('keys', 'key-entries'), fromMarket('l', 'keys')]
    expect(groupApps(list, market).map(card)).toEqual([['token', 'Tokens', '1 token'], ['market:token', 'Coins', '1 contract'], ['keys'], ['market:keys', 'Locks', '1 contract']])
    expect(place(list, 'c', market)).toEqual({ app: 'market:token', item: 'c' })
  })
  test('Onboarding (root-only, one per root) opens directly, like a single', () => {
    const list = [builtin('issuer', 'onboarding'), builtin('tok', 'token')]
    expect(groupApps(list).map(card)).toEqual([['issuer'], ['token', 'Tokens', '1 token']])
    expect(place(list, 'issuer')).toEqual({ app: 'issuer' })
  })
  test('the last instance gone: no collection', () => {
    expect(groupApps(chain.filter((c) => c.name !== 'tok')).map((e) => e.app)).not.toContain('token')
  })
})

describe('place', () => {
  test('a single opens as its app; an instance in its kind\'s collection; unknown in Other', () => {
    expect(place(chain, 'keys')).toEqual({ app: 'keys' })
    expect(place(chain, 'ops')).toEqual({ app: 'key-group', item: 'ops' })
    expect(place(chain, 'bench')).toEqual({ app: 'other', item: 'bench' })
  })
})

describe('display metadata (plan 42)', () => {
  const at = (c: ContractView, meta: ContractView['meta']): ContractView => ({ ...c, meta })
  const list = [builtin('keys', 'key-entries'), at(builtin('admins', 'key-group'), { position: 2 }), builtin('policy', 'policy'),
    at(builtin('ops', 'key-group'), { position: 0 }), at(builtin('tok', 'token'), { position: 1 })]
  test('lower position first, the rest after in Aliases order; an app sits where its first contract sits; rows in the same order', () => {
    expect(groupApps(list).map((e) => e.app)).toEqual(['key-group', 'token', 'keys', 'policy'])
    const groups = groupApps(list).find((e) => e.app === 'key-group')!
    expect('collection' in groups && groups.collection.map((c) => c.name)).toEqual(['ops', 'admins'])
  })
  test('labelOf: the label, else the alias (blank, none or not listed)', () => {
    const named = [at(builtin('admins', 'key-group'), { label: 'Admins team' }), at(builtin('ops', 'key-group'), { label: '' })]
    expect(labelOf(named, 'admins')).toBe('Admins team')
    expect(labelOf(named, 'ops')).toBe('ops')
    expect(labelOf([at(builtin('ops', 'key-group'), { label: '  ' })], 'ops')).toBe('ops')
    expect(labelOf(named, 'gone')).toBe('gone')
  })
  test('iconOf: a type icon id, else the kind\'s type, else Custom', () => {
    const keys = builtin('keys', 'key-entries')
    expect(iconOf(at(keys, { icon: 'Token' }), kindOf(keys))).toBe('Token')
    expect(iconOf(at(keys, { icon: 'nope' }), kindOf(keys))).toBe('Registry')
    expect(iconOf(at(keys, { icon: 'toString' }), kindOf(keys))).toBe('Registry')
    expect(iconOf(view('bench', ''))).toBe('Custom')
  })
})
