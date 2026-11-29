// A walkthrough as data: steps, each checked against fresh chain state.
import type { Address } from 'viem'
import type { Workspace } from '@evmb/workspace'
import type { Wallets } from '@mychain/signer'

/** the app page a step opens */
export type Go = 'you' | 'root' | 'onboarding' | 'chains' | 'key-groups' | 'wallets'
/** `state`: values carried between steps (a check may write them) */
export type Check = (ctx: { ws: Workspace; wallets: Wallets; me?: Address; state: Record<string, string> }) => Promise<{ pass: boolean; why: string }>
export type Step = { id: string; title: string; text: string; go?: Go; check: Check }
export type Walkthrough = { id: string; title: string; summary: string; steps: Step[] }
