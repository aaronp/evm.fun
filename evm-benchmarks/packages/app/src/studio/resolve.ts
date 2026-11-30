import { hexToBytes, type Abi } from 'viem'
import type { CompileResult } from '@evmb/solc'
import { parseRecipe, sha256Hex, type ContractView, type Draft } from '@evmb/workspace'
import { builtinContract } from './catalogue'
import { loadIndex, loadSource } from './market'

/** `error`: resolving threw (e.g. the compile failed); set by the caller, never returned here. */
export type Resolved = { abi: Abi } | { missing: true } | { changed: true } | { none: true } | { error: string }
type Deps = { drafts: Draft[]; compile: (src: string) => Promise<CompileResult>; marketUrl: string; f?: typeof fetch }

// ponytail: in-memory, per page load; add eviction if sources get large.
const compiled = new Map<string, Promise<CompileResult>>()

/** The ABI a contract's recipe points at: none (no recipe), missing (source unavailable), changed (hash differs). */
export async function resolveAbi(c: ContractView, d: Deps): Promise<Resolved> {
  const r = parseRecipe(c.recipe)
  if (!r) return { none: true }
  if (r.kind === 'builtin') {
    const b = builtinContract(r.id)
    if (!b) return { none: true }
    return await sha256Hex(hexToBytes(b.bytecode)) === r.sha256 ? { abi: b.abi } : { changed: true }
  }
  // the recipe's own source: the market entry's, or this browser's draft
  const own = r.kind === 'market'
    ? await loadIndex(r.index, d.f).then((es) => {
      const e = es.find((x) => x.id === r.id)
      return e ? loadSource(r.index, e, d.f) : undefined
    }).catch(() => undefined)
    : d.drafts.find((x) => x.id === r.id)?.source
  const matches = async (t: string) => await sha256Hex(t) === r.sha256
  let source = own !== undefined && await matches(own) ? own : undefined
  if (source === undefined && r.kind === 'draft') {
    // a draft not in this browser: the current marketplace may hold the same source
    for (const e of await loadIndex(d.marketUrl, d.f).catch(() => [])) {
      const t = await loadSource(d.marketUrl, e, d.f).catch(() => undefined)
      if (t !== undefined && await matches(t)) { source = t; break }
    }
  }
  if (source === undefined) return own !== undefined ? { changed: true } : { missing: true }
  let p = compiled.get(r.sha256)
  // a failed compile isn't kept: the next open tries again
  if (!p) compiled.set(r.sha256, p = d.compile(source).catch((e) => { compiled.delete(r.sha256); throw e }))
  const abi = (await p).contracts.find((x) => x.name === r.contract)?.abi
  return abi ? { abi: abi as Abi } : { changed: true }
}
