import type { AbiParameter } from 'viem'
import { parseAbiValue } from '@evmb/workspace'
import { C, FONT, S } from '../theme'

const label = (p: AbiParameter, i: number) => p.name || `argument ${i + 1}`

/** One text value per input → viem-typed args (bigint ints, bool, JSON for arrays and tuples), or the first input's error. */
export function parseArgs(inputs: readonly AbiParameter[], values: string[]): { args: unknown[] } | { error: string } {
  const args: unknown[] = []
  for (const [i, p] of inputs.entries()) {
    try { args.push(parseAbiValue(p, values[i] ?? '')) } catch (e) { return { error: `${label(p, i)}: ${(e as Error).message}` } }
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
