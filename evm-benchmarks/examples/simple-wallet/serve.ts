// Builds main.ts and serves this folder on 5181.
import { join } from 'node:path'
const dir = import.meta.dir

/** The page's script, as served. `conditions: ['bun']`: the @mychain packages' exports give source to bun, dist to the rest. */
export async function bundle() {
  const built = await Bun.build({ entrypoints: [join(dir, 'main.ts')], target: 'browser', conditions: ['bun'] })
  if (!built.success) throw new Error(built.logs.join('\n'))
  return built.outputs[0].text()
}

if (import.meta.main) {
  const js = await bundle()
  Bun.serve({
    port: 5181,
    fetch(req) {
      if (new URL(req.url).pathname === '/main.js') return new Response(js, { headers: { 'content-type': 'text/javascript' } })
      return new Response(Bun.file(join(dir, 'index.html')))
    },
  })
  console.log(`simple wallet on http://localhost:5181 (bundle ${js.length} bytes)`)
}
