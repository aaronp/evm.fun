import { bytesToHex } from 'viem'

// Aliases.recipe strings: where a contract's ABI comes from (a built-in, a marketplace entry, a draft), pinned by sha256.
export type Recipe =
  | { kind: 'builtin'; id: string; sha256: string }
  | { kind: 'market'; index: string; id: string; version: string; contract: string; sha256: string }
  | { kind: 'draft'; id: string; contract: string; sha256: string }

export function formatRecipe(r: Recipe): string {
  if (r.kind === 'builtin') return `builtin:${r.id};sha256=${r.sha256}`
  if (r.kind === 'market') return `market:${r.index}#${r.id}@${r.version};contract=${r.contract};sha256=${r.sha256}`
  return `draft:${r.id};contract=${r.contract};sha256=${r.sha256}`
}

/** A recipe string's parts; '' or anything unknown → undefined. A market index URL is split at its last '#', the version at the last '@'. */
export function parseRecipe(s: string): Recipe | undefined {
  let m = /^builtin:(.+);sha256=([0-9a-f]+)$/.exec(s)
  if (m) return { kind: 'builtin', id: m[1]!, sha256: m[2]! }
  m = /^(market|draft):(.+);contract=([^;]+);sha256=([0-9a-f]+)$/.exec(s)
  if (!m) return
  const [, kind, head, contract, sha256] = m as unknown as [string, string, string, string, string]
  if (kind === 'draft') return { kind, id: head, contract, sha256 }
  const hash = head.lastIndexOf('#'), at = head.lastIndexOf('@')
  if (hash < 1 || at <= hash + 1 || at === head.length - 1) return
  return { kind, index: head.slice(0, hash), id: head.slice(hash + 1, at), version: head.slice(at + 1), contract, sha256 }
}

/** Lowercase hex sha256; a string is hashed as its UTF-8 bytes. */
export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))).slice(2)
}

/** Aliases.sol's validName: 1–32 of a-z, 0-9, '-'; not the built-in `access-controls`. */
export const validName = (s: string): boolean => /^[a-z0-9-]{1,32}$/.test(s) && s !== 'access-controls'
