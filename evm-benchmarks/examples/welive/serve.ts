// Builds main.ts and serves this folder on 5180. MYCHAIN_URL (default the Chain app on 5174) and SIMPLE_WALLET_URL
// (default the Simple wallet on 5181) are baked into the bundle.
import { join } from 'node:path'
const dir = import.meta.dir

/** The page's script, as served. `conditions: ['bun']`: the @mychain packages' exports give source to bun, dist to the rest. */
export async function bundle() {
  const built = await Bun.build({
    entrypoints: [join(dir, 'main.ts')],
    target: 'browser',
    conditions: ['bun'],
    define: {
      'globalThis.MYCHAIN_URL': JSON.stringify(process.env.MYCHAIN_URL ?? 'http://localhost:5174/'),
      'globalThis.SIMPLE_WALLET_URL': JSON.stringify(process.env.SIMPLE_WALLET_URL ?? 'http://localhost:5181/'),
    },
  })
  if (!built.success) throw new Error(built.logs.join('\n'))
  return built.outputs[0].text()
}

if (import.meta.main) {
  const js = await bundle()
  Bun.serve({
    port: 5180,
    fetch(req) {
      const p = new URL(req.url).pathname
      if (p === '/main.js') return new Response(js, { headers: { 'content-type': 'text/javascript' } })
      return new Response(Bun.file(join(dir, 'index.html')))
    },
  })
  console.log(`welive.here on http://localhost:5180 (bundle ${js.length} bytes)`)
}
