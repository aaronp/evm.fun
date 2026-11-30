// The built-in contracts' Solidity, by file name (`KeyEntries.sol`), bundled by Vite; empty where there is no `import.meta.glob` (bun test injects its own).
let files: Record<string, string> = {}
try { files = import.meta.glob('../../../contracts/src/*.sol', { query: '?raw', import: 'default', eager: true }) } catch { /* not under Vite */ }
export const builtinSources: Record<string, string> = Object.fromEntries(Object.entries(files).map(([p, s]) => [p.split('/').pop()!, s]))
