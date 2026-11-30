import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flatten } from '../src/studio/flatten'

const dir = join(import.meta.dir, '../../contracts/src')
const sources = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.sol')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]))
const at = (s: string, x: string) => s.indexOf(x)

describe('flatten', () => {
  const flat = flatten('KeyEntries.sol', sources)
  test('dependencies before dependents, each file once', () => {
    expect(at(flat, 'interface IPolicy')).toBeGreaterThanOrEqual(0)
    expect(at(flat, 'contract SignedActions')).toBeGreaterThanOrEqual(0)
    expect(at(flat, 'contract SignedActions')).toBeLessThan(at(flat, 'contract Guarded'))
    expect(at(flat, 'interface IPolicy')).toBeLessThan(at(flat, 'contract Guarded'))
    expect(at(flat, 'contract Guarded')).toBeLessThan(at(flat, 'contract KeyEntries'))
    expect(flat.match(/abstract contract SignedActions|contract SignedActions/g)).toHaveLength(1)
  })
  test('one SPDX, one pragma, no relative imports', () => {
    expect(flat.match(/SPDX-License-Identifier/g)).toHaveLength(1)
    expect(flat.match(/^pragma solidity/gm)).toHaveLength(1)
    expect(flat).not.toMatch(/import\s[^;]*"\.\//)
  })
  test('named imports from a relative file are inlined too', () => {
    const f = flatten('A.sol', { 'A.sol': 'import {B} from "./B.sol";\ncontract A is B {}', 'B.sol': 'contract B {}' })
    expect(f).not.toContain('import')
    expect(at(f, 'contract B')).toBeLessThan(at(f, 'contract A'))
  })
  test('missing import', () => {
    expect(() => flatten('A.sol', { 'A.sol': 'import "./X.sol";\ncontract A {}' })).toThrow('Source not found: X.sol')
  })
})
