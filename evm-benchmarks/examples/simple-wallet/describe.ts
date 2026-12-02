import type { GrantRequest, Payload } from '../../packages/signer/src'

function payloadLines(p: Payload): string[] {
  if (p.kind === 'transaction') {
    const { chainId, nonce, to, data, gas } = p.tx
    // a deploy's data is init code, not a call: no function line
    return [
      ...(to ? [`transaction to: ${to}`, `function: ${data.length >= 10 ? data.slice(0, 10) : '(none)'}`]
        : [`transaction: deploy a contract (${(data.length - 2) / 2} bytes of init code)`]),
      `chain id: ${chainId}, nonce ${nonce}, gas ${gas}`,
    ]
  }
  if (p.kind === 'request') return [`request: ${p.request.method} ${p.request.target}`]
  const m = p.typedData.message as { data?: string; deadline?: number }
  return [
    `function: ${m.data?.slice(0, 10) ?? '(none)'}`,
    `deadline: ${typeof m.deadline === 'number' ? new Date(m.deadline * 1000).toISOString() : '(none)'}`,
  ]
}

/** The lines a request card shows. */
export function describe(r: GrantRequest | { payload: Payload; purpose: string }): string[] {
  if ('payload' in r) return [`purpose: ${r.purpose}`, ...payloadLines(r.payload)]
  const where = r.contract === '*'
    ? [`act as this key on ${r.chain === '*' ? 'every chain' : `${r.chain} (${r.chainId})`}`]
    : [`chain: ${r.chain} (${r.chainId})`, `contract: ${r.contract}`]
  return [`origin: ${r.origin ?? '(unknown)'}`, `purpose: ${r.purpose}`, ...where,
    `functions: ${r.functions?.join(', ') ?? 'any'}`, ...(r.deploy ? ['may deploy contracts'] : [])]
}
