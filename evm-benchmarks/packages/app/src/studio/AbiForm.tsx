import { encodeAbiParameters, type AbiParameter } from 'viem'
import { C, FONT, S } from '../theme'

const label = (p: AbiParameter, i: number) => p.name || `argument ${i + 1}`

// JSON with its integers kept exact as bigint: each bare integer token (not inside a string) is tagged before parsing
const INT = '\u0000int:'
const parseJson = (v: string): unknown =>
  JSON.parse(v.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (t) => (/^-?\d+$/.test(t) ? `"\\u0000int:${t}"` : t)),
    // a non-integer number throws here, as BigInt(1.5) does
    (_, x) => (typeof x === 'string' && x.startsWith(INT) ? BigInt(x.slice(INT.length)) : typeof x === 'number' ? BigInt(x) : x))

/** One text value per input → viem-typed args (bigint ints, bool, JSON for arrays and tuples), or the first input's error. */
export function parseArgs(inputs: readonly AbiParameter[], values: string[]): { args: unknown[] } | { error: string } {
  const args: unknown[] = []
  for (const [i, p] of inputs.entries()) {
    const v = (values[i] ?? '').trim()
    const bad = { error: `${label(p, i)}: expected ${p.type}` }
    let a: unknown = v
    if (/^u?int\d*$/.test(p.type)) {
      if (!/^-?\d+$/.test(v)) return bad
      a = BigInt(v)
    } else if (p.type === 'bool') {
      if (v !== 'true' && v !== 'false') return bad
      a = v === 'true'
    } else if (p.type.endsWith(']') || p.type === 'tuple') {
      try { a = parseJson(v) } catch { return bad }
    } else if (p.type === 'string') {
      a = values[i] ?? ''
    }
    // viem checks the rest: ranges, addresses, bytes sizes, array element types
    try { encodeAbiParameters([p], [a]) } catch (e) { return { error: `${label(p, i)}: ${(e as { shortMessage?: string }).shortMessage ?? String(e)}` } }
    args.push(a)
  }
  return { args }
}

/** A labelled text input per ABI input (`name` and `type`); the parent parses with `parseArgs`. */
export function AbiForm(p: { inputs: readonly AbiParameter[]; values: string[]; onChange(values: string[]): void; disabled?: boolean }) {
  return (
    <>
      {p.inputs.map((x, i) => (
        <label key={i} style={S.label}>
          <span>{label(x, i)} <span style={{ fontFamily: FONT.mono, fontSize: 12, color: C.muted }}>{x.type}</span></span>
          <input type="text" value={p.values[i] ?? ''} disabled={p.disabled} spellCheck={false}
            onChange={(e) => p.onChange(p.inputs.map((_, j) => (j === i ? e.target.value : p.values[j] ?? '')))} style={S.input} />
        </label>
      ))}
    </>
  )
}
