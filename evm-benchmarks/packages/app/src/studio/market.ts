export type MarketEntry = { id: string; name: string; type: string; version: string; roles: string[]; desc: string; source: string; contract?: string; routes?: string }

const str = (v: unknown): v is string => typeof v === 'string'
/** No recipe separator (`#`, `;`, `@`), so the entry's recipe parses back. */
const part = (v: string) => !/[#;@]/.test(v)

/** `{ contracts: [...] }` → entries; anything else throws. Hosted ABIs are ignored. */
export function parseIndex(json: unknown): MarketEntry[] {
  const list = (json as { contracts?: unknown } | null)?.contracts
  if (!Array.isArray(list)) throw new Error('bad marketplace index')
  return list.map((e) => {
    if (!e || !str(e.id) || !str(e.name) || !str(e.source) || !part(e.id) || (str(e.version) && !part(e.version))) throw new Error('bad marketplace index')
    return {
      id: e.id, name: e.name, type: str(e.type) ? e.type : 'Custom', version: str(e.version) ? e.version : '',
      roles: Array.isArray(e.roles) ? e.roles.filter(str) : [], desc: str(e.desc) ? e.desc : '',
      source: e.source, ...(str(e.contract) ? { contract: e.contract } : {}), ...(str(e.routes) ? { routes: e.routes } : {}),
    }
  })
}

async function get(url: string, f: typeof fetch): Promise<Response> {
  const r = await f(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return r
}

export async function loadIndex(url: string, f: typeof fetch = fetch): Promise<MarketEntry[]> {
  const r = await get(url, f)
  return parseIndex(await r.json().catch(() => { throw new Error('bad marketplace index') }))
}

/** The entry's Solidity source, resolved against the index URL. */
export async function loadSource(url: string, e: MarketEntry, f: typeof fetch = fetch): Promise<string> {
  return (await get(new URL(e.source, url).href, f)).text()
}

/** The entry's Routes file (a mapping's JSON text; the entry must have `routes`), resolved against the index URL. */
export async function loadRoutes(url: string, e: MarketEntry, f: typeof fetch = fetch): Promise<string> {
  return (await get(new URL(e.routes!, url).href, f)).text()
}
