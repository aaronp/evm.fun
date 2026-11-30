import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { CompileResult } from '@evmb/solc'
import { defaultMapping, mappingText, type ChainRecord, type Draft } from '@evmb/workspace'
import { CreateTab, forkDraft, starterSource } from '../src/studio/CreateTab'
import { EditorPage } from '../src/studio/EditorPage'
import { items } from '../src/studio/catalogue'
import type { MarketEntry } from '../src/studio/market'

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '').replaceAll('&#x27;', "'")
const noop = () => {}
const URL_ = 'https://m.test/market/index.json'
const root: ChainRecord = { id: 'root', name: 'Root', desc: '', createdAt: 0, status: 'shared' }
const kv: MarketEntry = { id: 'kv', name: 'Key–value store', type: 'Storage', version: 'v0.1', roles: ['Writer'], desc: 'Shared keys.', source: 'KeyValueStore.sol', contract: 'KeyValueStore' }
const draft: Draft = { id: 'd1', name: 'Revenue share', source: starterSource('Revenue share'), updatedAt: Date.now() }
const market = items([kv], URL_)
const deployButton = (h: string) => /<button[^>]*>Deploy to Root<\/button>/.exec(h)![0]
const editor = (result?: CompileResult, d: Draft = draft) => html(
  <EditorPage chain={root} installed={[]} canInstall draft={d} initialResult={result} onSave={async (d) => ({ ...draft, ...d })} onInstall={async () => {}} onBack={noop} />,
)

test('the editor without Deploy permission says the chain\'s reason', () => {
  const h = html(<EditorPage chain={root} installed={[]} canInstall={false} denied="Only members of admins can add here." draft={draft} onSave={async (d) => ({ ...draft, ...d })} onInstall={async () => {}} onBack={noop} />)
  expect(h).toContain('Only members of admins can add here.')
  expect(h).not.toContain('Deploy permission')
})

describe('create your own', () => {
  test('three cards, Import compiled not built yet, and Your drafts with a draft', () => {
    const h = html(<CreateTab market={market} drafts={[draft]} onCreate={noop} onFork={noop} onOpen={noop} onDelete={noop} />)
    expect(h).toContain('>Blank contract<')
    expect(h).toContain('>Create and edit</button>')
    expect(h).toContain('>Fork a marketplace contract<')
    expect(h).toContain("Start from an existing contract's source.")
    expect(h).toContain('>Key–value store</option>')
    const imp = /Import compiled[\s\S]*?Not in this prototype yet/.exec(h)![0]
    expect(imp).toContain('Upload bytecode and ABI from your own toolchain.')
    expect(h).toContain('>Your drafts<')
    expect(h).toContain('>Revenue share<')
    expect(h).toContain('just now')
  })

  test('the starter source names the contract in PascalCase', () => {
    const s = starterSource('Revenue share')
    expect(s).toContain('contract RevenueShare { }')
    expect(s.startsWith('// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;')).toBe(true)
  })

  test('a fork: the entry source, its name and the market recipe prefix', async () => {
    const f = (async (u: string) => u === 'https://m.test/market/KeyValueStore.sol' ? new Response('contract KeyValueStore {}') : new Response('', { status: 404 })) as unknown as typeof fetch
    expect(await forkDraft(market[0]!, URL_, f)).toEqual({ name: 'Key–value store', source: 'contract KeyValueStore {}', from: `market:${URL_}#kv@v0.1` })
  })
})

describe('the editor', () => {
  const two: CompileResult = {
    contracts: [{ file: 'f', name: 'A', abi: [], bytecode: '0x01' }, { file: 'f', name: 'B', abi: [], bytecode: '0x02' }],
    errors: [{ severity: 'warning', message: 'Warning: unused variable', line: 3 }],
  }
  test('before a compile: Compile, Save draft, Name on this chain, deploy disabled', () => {
    const h = editor()
    expect(h).toContain('>Revenue share<')
    expect(h).toContain('>Compile</button>')
    expect(h).toContain('>Save draft</button>')
    expect(h).toContain('value="revenue-share"')
    expect(deployButton(h)).toContain('disabled=""')
  })
  test('errors list their line; a failed compile keeps deploy disabled', () => {
    const h = editor({ contracts: [], errors: [{ severity: 'error', message: 'ParserError: expected ;', line: 3 }] })
    expect(h).toMatch(/<button[^>]*>line 3<\/button>/)
    expect(h).toContain('ParserError: expected ;')
    expect(deployButton(h)).toContain('disabled=""')
  })
  test('two contracts: a picker, and deploy enabled', () => {
    const h = editor(two)
    const picker = /<select[^>]*aria-label="Contract"[\s\S]*?<\/select>/.exec(h)![0]
    expect([...picker.matchAll(/<option[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['A', 'B'])
    expect(h).toMatch(/<button[^>]*>line 3<\/button>/)
    expect(deployButton(h)).not.toContain('disabled=""')
  })
  test('a Routes tab beside the source: the default mapping of the last compile; a draft\'s own routes; bad JSON says why', () => {
    const abi = [{ type: 'function', name: 'get', stateMutability: 'view', inputs: [{ name: 'key', type: 'string' }], outputs: [{ name: '', type: 'string' }] }] as const
    const h = editor({ contracts: [{ file: 'f', name: 'A', abi, bytecode: '0x01' }], errors: [] })
    expect(h).toMatch(/<button[^>]*role="tab"[^>]*>Contract.sol<\/button>/)
    expect(h).toMatch(/<button[^>]*role="tab"[^>]*>Routes<\/button>/)
    const routes = (x: string) => /<textarea[^>]*aria-label="Routes"[^>]*>([\s\S]*?)<\/textarea>/.exec(x)![1]!.replaceAll('&quot;', '"')
    expect(routes(h)).toBe(mappingText(defaultMapping(abi)))
    expect(h).not.toContain('role="alert"')
    const own = editor(undefined, { ...draft, routes: '{"version": 1, "functions": [], "routes": []}' })
    expect(routes(own)).toBe('{"version": 1, "functions": [], "routes": []}')
    const bad = editor(undefined, { ...draft, routes: '{' })
    expect(bad).toMatch(/role="alert"[^>]*>not JSON/)
  })
})
