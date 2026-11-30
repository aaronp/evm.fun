import type { GrantRequest, Payload } from '../../packages/signer/src'

/** The lines a request card shows. */
export function describe(r: GrantRequest | { payload: Payload; purpose: string }): string[] {
  if ('payload' in r) {
    const m = r.payload.typedData.message as { data?: string; deadline?: number }
    return [
      `purpose: ${r.purpose}`,
      `function: ${m.data?.slice(0, 10) ?? '(none)'}`,
      `deadline: ${typeof m.deadline === 'number' ? new Date(m.deadline * 1000).toISOString() : '(none)'}`,
    ]
  }
  return [
    `origin: ${r.origin ?? '(unknown)'}`,
    `purpose: ${r.purpose}`,
    `chain: ${r.chain} (${r.chainId})`,
    `contract: ${r.contract}`,
    `functions: ${r.functions?.join(', ') ?? 'any'}`,
  ]
}
