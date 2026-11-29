// "Root moves to a wallet": root's admin key hands root over to this browser's own key and the simple wallet's.
// Every check reads root afresh; `state.root` (step 1) and `state.code` (step 4) carry what later steps compare against.
import type { KeyView, Workspace } from '@evmb/workspace'
import type { Wallets } from '@mychain/signer'
import { cancelled } from '../state'
import { short } from '../theme'
import type { Check, Walkthrough } from './types'

const THIS_BROWSER = 'this-browser', SIMPLE = 'simple-wallet'
export const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase()
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** root's `me` as read now */
async function rootKeys(ws: Workspace): Promise<KeyView[]> {
  const v = await ws.identity('root')
  if (!v || v === 'unsupported') throw new Error('root has no identity')
  return v.keys
}
/** the addresses this browser's wallet holds now */
async function held(wallets: Wallets): Promise<string[]> {
  const f = wallets.get(THIS_BROWSER)
  return f.ok ? (await f.wallet.keys()).map((k) => k.address) : []
}
/** `fn`, a read that fails saying why; a cancelled passphrase prompt rejects, so the ribbon stops re-asking */
export const reading = (fn: Check): Check => (ctx) => fn(ctx).catch((e) => {
  if (cancelled(e)) throw e
  return { pass: false, why: `Couldn’t read root: ${message(e)}` }
})
const noRoot = { pass: false, why: 'The ROOT key wasn’t recorded: go back to step 1.' }

export const rootMovesToAWallet: Walkthrough = {
  id: 'root-moves-to-a-wallet',
  title: 'Root moves to a wallet',
  summary: 'Root’s admin key adds this browser’s key and the simple wallet’s, the simple wallet issues a deploy code and removes the admin key, and the code creates a chain.',
  steps: [
    {
      id: 'import-root', title: 'Import the ROOT key', go: 'wallets',
      text: 'Import root’s admin key (ROOT_ADMIN_KEY in .env.local): Wallets → This browser → Import…. The app then uses it. If Root isn’t in your chains, open it: Open a chain → root.',
      check: reading(async ({ ws, wallets, state }) => {
        const mine = await held(wallets)
        const k = (await rootKeys(ws)).find((k) => mine.some((a) => same(a, k.key)))
        if (!k) return { pass: false, why: 'This browser holds no key root lists yet.' }
        state.root = k.key
        return { pass: true, why: `This browser holds ${short(k.key)}, a key of root’s.` }
      }),
    },
    {
      id: 'add-browser-key', title: 'Add this browser’s own key to root', go: 'you',
      text: 'Under Root’s keys, Add key: this browser’s own key (not the ROOT key), signed by the ROOT key with This browser. Then switch the app to that key (profile menu → Use …), so it can still read root after step 5.',
      check: reading(async ({ ws, wallets, me, state }) => {
        if (!state.root) return noRoot
        const mine = await held(wallets)
        const k = (await rootKeys(ws)).find((k) => ws.walletOf(k) === THIS_BROWSER && !same(k.key, state.root) && mine.some((a) => same(a, k.key)))
        if (!k) return { pass: false, why: 'Root lists no key this browser holds besides the ROOT key.' }
        // step 5 removes the ROOT key: an app still using it could no longer read root
        if (same(state.root, me)) return { pass: false, why: `Root lists ${short(k.key)} from this browser, but the app still uses the ROOT key. Switch the app to ${short(k.key)}: profile menu → Use ….` }
        return { pass: true, why: `Root lists ${short(k.key)} from this browser.${same(k.key, me) ? '' : ' Switch the app to it: profile menu → Use ….'}` }
      }),
    },
    {
      id: 'add-simple-wallet-key', title: 'Add a simple wallet key to root', go: 'you',
      text: 'Open the simple wallet (localhost:5181). Under Root’s keys, Add key from Simple wallet, signed with This browser. Approve in Simple wallet.',
      check: reading(async ({ ws }) => {
        const k = (await rootKeys(ws)).find((k) => ws.walletOf(k) === SIMPLE)
        return k ? { pass: true, why: `Root lists ${short(k.key)} from Simple wallet.` } : { pass: false, why: 'Root lists no key from Simple wallet yet.' }
      }),
    },
    {
      id: 'issue-code', title: 'Issue a deploy code, signed by the simple wallet', go: 'onboarding',
      text: 'On Onboarding, issue a code, signed with Simple wallet. Approve in Simple wallet. Keep the code: step 6 redeems it.',
      // the first check, when the step opens, notes the codes already there: only a code issued since passes
      check: reading(async ({ ws, state }) => {
        const [keys, codes] = await Promise.all([rootKeys(ws), ws.codes()])
        if (state.codesBefore === undefined) state.codesBefore = codes.map((c) => c.hash).join(',')
        const before = new Set(state.codesBefore.split(','))
        const c = codes.find((c) => !before.has(c.hash) && keys.some((k) => ws.walletOf(k) === SIMPLE && same(k.key, c.issuer)))
        if (!c) return { pass: false, why: 'No new code issued by a Simple wallet key yet.' }
        state.code = c.hash
        return { pass: true, why: `“${c.label}” was issued by ${short(c.issuer)} (Simple wallet).` }
      }),
    },
    {
      id: 'remove-root', title: 'Remove the ROOT key, signed by the simple wallet', go: 'you',
      text: 'Under Root’s keys, remove the ROOT key, signed with Simple wallet. Approve in Simple wallet.',
      check: reading(async ({ ws, state }) => {
        if (!state.root) return noRoot
        return (await rootKeys(ws)).some((k) => same(k.key, state.root))
          ? { pass: false, why: `Root still lists the ROOT key ${short(state.root)}.` }
          : { pass: true, why: `The ROOT key ${short(state.root)} is gone from root.` }
      }),
    },
    {
      id: 'create-chain', title: 'Redeem the code and create a chain', go: 'chains',
      text: 'New chain, then Deploy it with the code from step 4: deploying redeems it.',
      check: reading(async ({ ws, state }) => {
        if (!state.code) return { pass: false, why: 'No code was recorded: go back to step 4.' }
        const grants = (await ws.codes()).find((c) => c.hash === state.code)?.grants ?? []
        const chain = ws.chains().find((c) => c.status === 'deployed' && grants.some((g) => g.chainId === c.id))
        return chain ? { pass: true, why: `“${chain.name}” was created with the code.` } : { pass: false, why: 'No deployed chain here was created with that code yet.' }
      }),
    },
  ],
}
