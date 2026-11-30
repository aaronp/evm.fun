import { describe, expect, test } from 'bun:test'
import type { ContractView } from '@evmb/workspace'
import { groupApps, place } from '../src/apps/group'
import type { MarketEntry } from '../src/studio/market'

const SHA = 'ab'.repeat(32)
const URL_ = 'https://m.test/market/index.json'
const view = (name: string, recipe: string): ContractView => ({ name, address: '0x0000000000000000000000000000000000000001', recipe, params: '', access: '0x0000000000000000000000000000000000000002' })
const builtin = (name: string, id: string) => view(name, `builtin:${id};sha256=${SHA}`)
const kv: MarketEntry = { id: 'kv', name: 'Key-value store', type: 'Storage', version: 'v0.1', roles: [], desc: '', source: 'KeyValueStore.sol' }
const things: MarketEntry = { ...kv, id: 'things', name: 'Things' }
const market = { url: URL_, entries: [kv, things] }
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
    expect(groupApps(list, market).map(card)).toEqual([['http-api', 'APIs', '1 API'], ['kv', 'Key-value stores', '2 contracts'], ['things', 'Things', '1 contract']])
    expect(groupApps(list).map(card)).toEqual([['http-api', 'APIs', '1 API'], ['other', 'Other contracts', '3 contracts']])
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
