import type { Walkthrough } from './types'

/** The step after `i` once its check passed; `i` otherwise (and on the last step). */
export const advance = (w: Walkthrough, i: number, result: { pass: boolean }): number =>
  result.pass && i < w.steps.length - 1 ? i + 1 : i

/** `?auto=5s`: milliseconds; `null` for "off"; `undefined` when the text isn't a delay. Accepts `5s`, `3` (seconds), `1500ms`, `0.5m`. */
export function parseAuto(text: string | null | undefined): number | null | undefined {
  if (text == null) return undefined
  const t = text.trim().toLowerCase()
  if (t === 'off' || t === 'false') return null
  const m = /^(\d+(?:\.\d+)?)(ms|s|m)?$/.exec(t)
  if (!m) return undefined
  const ms = Number(m[1]) * (m[2] === 'ms' ? 1 : m[2] === 'm' ? 60_000 : 1000)
  return ms > 0 ? Math.round(ms) : null
}
