// Builds main.ts and serves this folder on 5180. MYCHAIN_URL (env, default the Chain app on 5174) is baked into the bundle.
import { join } from 'node:path'
const dir = import.meta.dir
const built = await Bun.build({
  entrypoints: [join(dir, 'main.ts')],
  target: 'browser',
  define: { 'globalThis.MYCHAIN_URL': JSON.stringify(process.env.MYCHAIN_URL ?? 'http://localhost:5174/') },
})
if (!built.success) { console.error(built.logs.join('\n')); process.exit(1) }
const js = await built.outputs[0].text()
Bun.serve({
  port: 5180,
  fetch(req) {
    const p = new URL(req.url).pathname
    if (p === '/main.js') return new Response(js, { headers: { 'content-type': 'text/javascript' } })
    return new Response(Bun.file(join(dir, 'index.html')))
  },
})
console.log(`welive.here on http://localhost:5180 (bundle ${js.length} bytes)`)
