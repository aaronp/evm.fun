import { describe, expect, test } from 'bun:test'
import { formatNav, parseNav, refApp, refOf, type Nav } from '../src/nav'

describe('navigation in the URL', () => {
  test('round-trips every field', () => {
    const n: Nav = { s: 'contracts', on: 'root', app: 'key-group', item: 'admins', panel: 'Events' }
    expect(formatNav(n, '')).toBe('?s=contracts&on=root&app=key-group&item=admins&panel=events')
    expect(parseNav(formatNav(n, ''))).toEqual(n)
    for (const panel of ['Permissions', 'Read & write', 'Events', 'ABI', 'Block explorer', 'APIs'] as const)
      expect(parseNav(formatNav({ panel }, '')).panel).toBe(panel)
  })

  test('sel: the selected row, lowercase, after panel', () => {
    const n: Nav = { s: 'contracts', on: 'root', app: 'keys', sel: '0x00000000000000000000000000000000000000aa' }
    expect(formatNav({ ...n, panel: 'ABI' }, '?auto=1')).toBe('?s=contracts&on=root&app=keys&panel=abi&sel=0x00000000000000000000000000000000000000aa&auto=1')
    expect(parseNav(formatNav(n, ''))).toEqual(n)
    expect(parseNav('?sel=0xAB').sel).toBe('0xab')
  })

  test('keeps chain, code, approve and auto, after its own params', () => {
    expect(formatNav({ s: 'chains', on: 'c1' }, '?code=x&chain=y&auto=1')).toBe('?s=chains&on=c1&code=x&chain=y&auto=1')
    expect(formatNav({ s: 'wallets' }, '?app=old&item=gone&panel=abi&approve')).toBe('?s=wallets&approve=')
  })

  test('order is s, on, app, item, panel whatever the input order', () => {
    expect(formatNav({ panel: 'ABI', item: 'i', app: 'a', on: 'o', s: 'contracts' }, '?auto=1&s=chains')).toBe('?s=contracts&on=o&app=a&item=i&panel=abi&auto=1')
  })

  test('empty fields are omitted; nothing at all is an empty search', () => {
    expect(formatNav({ s: 'chains', on: '', app: undefined }, '')).toBe('?s=chains')
    expect(formatNav({}, '')).toBe('')
    expect(parseNav('?s=chains&on=&app=')).toEqual({ s: 'chains' })
  })

  test('unknown s and panel are ignored, other params are not navigation', () => {
    expect(parseNav('?s=bogus&panel=nope&code=x&on=c1')).toEqual({ on: 'c1' })
    expect(parseNav('')).toEqual({})
  })

  test('a contact or group as app', () => {
    expect(refOf('contact:abc')).toEqual({ kind: 'contact', id: 'abc' })
    expect(refOf('group:g:1')).toEqual({ kind: 'group', id: 'g:1' })
    expect(refOf('wallet:x')).toBeUndefined()
    expect(refOf(undefined)).toBeUndefined()
    expect(refApp({ kind: 'group', id: 'g1' })).toBe('group:g1')
  })
})
