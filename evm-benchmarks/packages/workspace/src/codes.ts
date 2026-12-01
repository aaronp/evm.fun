// Onboarding codes as the apps type and show them (on chain: 4–16 of A–Z 0–9).
export { codeHash } from '@evmb/node' // what CodeView.hash is: keccak256 of the stored code
export { normalizeCode, isValidCode, generateOnboardingCode as generateCode } from '@evmb/node'
/** "205117" → "205 117"; any other code as stored. */
export const formatCode = (c: string) => (/^\d{6}$/.test(c) ? `${c.slice(0, 3)} ${c.slice(3)}` : c)

export const VALID_FOR = [
  { key: '1m', label: '1 minute', seconds: 60 },
  { key: '10m', label: '10 minutes', seconds: 600 },
  { key: '1h', label: '1 hour', seconds: 3600 },
  { key: '1d', label: '1 day', seconds: 86400 },
  { key: '1w', label: '1 week', seconds: 604800 },
] as const satisfies readonly { key: '1m' | '10m' | '1h' | '1d' | '1w'; label: string; seconds: number }[]
export const VOUCH_SECONDS = 600
