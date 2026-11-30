// Builds main.ts and serves this folder on 5181.
import { join } from 'node:path'
const dir = import.meta.dir
const built = await Bun.build({ entrypoints: [join(dir, 'main.ts')], target: 'browser' })
if (!built.success) { console.error(built.logs.join('\n')); process.exit(1) }
const js = await built.outputs[0].text()
Bun.serve({
  port: 5181,
  fetch(req) {
    if (new URL(req.url).pathname === '/main.js') return new Response(js, { headers: { 'content-type': 'text/javascript' } })
    return new Response(Bun.file(join(dir, 'index.html')))
  },
})
console.log(`simple wallet on http://localhost:5181 (bundle ${js.length} bytes)`)
