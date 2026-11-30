// One Solidity file from `entry` and its relative imports (a draft holds a single file).
const REL_IMPORT = /^[ \t]*import\b[^"';]*?(?:\bfrom\s+)?["']\.\/([^"']+)["'][^;]*;[ \t]*\r?\n?/gm
const SPDX = /^\/\/ SPDX-License-Identifier.*\r?\n?/m
// ponytail: keeps only the first pragma; files with different pragmas would need a combined range
const PRAGMA = /^pragma solidity.*\r?\n?/m

/** `entry` and the `./X.sol` files it imports, depth-first, each once, dependencies first; imports dropped, first SPDX and pragma kept. Throws `Source not found: <file>`. */
export function flatten(entry: string, sources: Record<string, string>): string {
  const done = new Set<string>()
  const parts: string[] = []
  const visit = (file: string) => {
    if (done.has(file)) return
    done.add(file)
    const text = sources[file]
    if (text === undefined) throw new Error(`Source not found: ${file}`)
    for (const m of text.matchAll(REL_IMPORT)) visit(m[1]!)
    parts.push(text.replace(REL_IMPORT, ''))
  }
  visit(entry)
  let spdx = false, pragma = false
  return parts.map((p) => {
    if (spdx) p = p.replace(SPDX, ''); else spdx = SPDX.test(p)
    if (pragma) p = p.replace(PRAGMA, ''); else pragma = PRAGMA.test(p)
    return p.trim()
  }).join('\n\n') + '\n'
}
