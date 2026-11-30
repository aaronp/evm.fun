// The app's flattened built-ins (Open in Studio) compile with the app's compiler.
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import solc from 'solc'
import { flatten } from '../../app/src/studio/flatten'
import { compile } from '../src/compile'

const dir = join(import.meta.dir, '../../contracts/src')
const sources = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.sol')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]))
const oz = dirname(dirname(dirname(Bun.resolveSync('@openzeppelin/contracts/package.json', import.meta.dir))))
const readImport = async (p: string) => { try { return readFileSync(join(oz, p), 'utf8') } catch { return null } }

describe('flattened built-ins', () => {
  test.each([['KeyEntries.sol', 'KeyEntries'], ['Onboarding.sol', 'Onboarding']])('%s compiles', async (file, name) => {
    const r = await compile(solc, { [file]: flatten(file, sources) }, readImport)
    expect(r.errors.filter((e) => e.severity === 'error')).toEqual([])
    expect(r.contracts.map((c) => c.name)).toContain(name)
  }, 60_000)
})
