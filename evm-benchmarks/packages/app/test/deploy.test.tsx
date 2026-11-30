import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { hexToBytes } from 'viem'
import { MintableToken } from '@evmb/contracts'
import { sha256Hex } from '@evmb/workspace'
import { AbiForm, parseArgs } from '../src/studio/AbiForm'
import { CreatePage, build } from '../src/studio/DeployPage'
import { builtins, items } from '../src/studio/catalogue'
import type { MarketEntry } from '../src/studio/market'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const me = '0x1234567890abcdef1234567890abcdef12345678' as const
const URL_ = 'https://m.test/market/index.json'
const kv: MarketEntry = { id: 'kv', name: 'Key–value store', type: 'Storage', version: 'v0.1', roles: ['Writer'], desc: 'Shared keys.', source: 'KeyValueStore.sol', contract: 'KeyValueStore' }

describe('studio', () => {
  test('Create your own: back to Contracts, then the editor cards', () => {
    const h = html(<CreatePage market={{ url: URL_, entries: [kv] }} drafts={[]} onBack={noop} onNewDraft={async () => {}} onOpenDraft={noop} onDeleteDraft={noop} />)
    expect(h).toMatch(/>Contracts<\/button> \/ Create your own<\/h2>/)
    expect(h).toContain('>Blank contract<')
  })

  test('build: a built-in from the package; a market entry compiled from its source, with its recipe', async () => {
    const t = await build(builtins[0]!, URL_)
    expect(t.bytecode).toBe(MintableToken.bytecode)
    expect(t.recipe).toBe(`builtin:token;sha256=${await sha256Hex(hexToBytes(MintableToken.bytecode))}`)
    const source = 'contract A {} contract KeyValueStore {}'
    const f = (async (u: string) => u === 'https://m.test/market/KeyValueStore.sol' ? new Response(source) : new Response('', { status: 404 })) as unknown as typeof fetch
    const abi = [{ type: 'constructor', inputs: [], stateMutability: 'nonpayable' }]
    const compile = async () => ({ contracts: [{ file: 'f', name: 'A', abi: [], bytecode: '0x01' as const }, { file: 'f', name: 'KeyValueStore', abi, bytecode: '0x02' as const }], errors: [] })
    const m = await build(items([kv], URL_)[builtins.length]!, URL_, compile, f)
    expect(m).toEqual({ abi, bytecode: '0x02', recipe: `market:${URL_}#kv@v0.1;contract=KeyValueStore;sha256=${await sha256Hex(source)}` })
    const bad = async () => ({ contracts: [], errors: [{ severity: 'error' as const, message: 'ParserError: oops', line: 3 }] })
    await expect(build(items([kv], URL_)[builtins.length]!, URL_, bad, f)).rejects.toThrow('ParserError: oops')
  })
})

describe('AbiForm', () => {
  const two = [{ name: 'name_', type: 'string' }, { name: 'symbol_', type: 'string' }]
  test('(string,string) renders two inputs', () => {
    const h = html(<AbiForm inputs={two} values={['', '']} onChange={noop} />)
    expect(h.match(/<input/g)!.length).toBe(2)
    expect(h).toContain('name_')
    expect(h).toContain('symbol_')
  })
  test('parseArgs: bad values are an error, good ones args', () => {
    expect(parseArgs([{ name: 'n', type: 'uint256' }], ['abc'])).toHaveProperty('error')
    expect(parseArgs([{ name: 'n', type: 'uint256' }], [''])).toHaveProperty('error')
    expect(parseArgs([{ name: 'n', type: 'uint8' }], ['-1'])).toHaveProperty('error')
    expect(parseArgs([{ name: 'n', type: 'uint8' }], ['256'])).toHaveProperty('error')
    expect(parseArgs([{ name: 'a', type: 'address' }], [''])).toHaveProperty('error')
    expect(parseArgs([{ name: 'b', type: 'bool' }], ['yes'])).toHaveProperty('error')
    expect((parseArgs([{ name: 'n', type: 'uint256' }], ['abc']) as { error: string }).error).toContain('n')
    expect(parseArgs(
      [{ name: 'n', type: 'uint8' }, { name: 'i', type: 'int16' }, { name: 'a', type: 'address' }, { name: 's', type: 'string' }, { name: 'b', type: 'bool' }, { name: 'x', type: 'uint256[]' }],
      [' 255 ', '-3', me, 'hi', 'true', '[1, 2]'],
    )).toEqual({ args: [255n, -3n, me, 'hi', true, [1n, 2n]] })
    // above 2^53: exact, in arrays and tuple fields; strings that look like numbers stay strings
    expect(parseArgs([{ name: 'x', type: 'uint256[]' }], ['[1234567890123456789]'])).toEqual({ args: [[1234567890123456789n]] })
    const t = { name: 't', type: 'tuple', components: [{ name: 'n', type: 'uint256' }, { name: 's', type: 'string' }] }
    expect(parseArgs([t], ['{"n": 1234567890123456789, "s": "12 3"}'])).toEqual({ args: [{ n: 1234567890123456789n, s: '12 3' }] })
    expect(parseArgs([{ name: 'x', type: 'uint256[]' }], ['[1.5]'])).toHaveProperty('error')
  })
})
