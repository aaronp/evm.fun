// "Key groups across wallets": a key group on root starts with a This browser key, gains a Simple wallet key and a pasted one,
// then loses the This browser key, signed through the Simple wallet. Every check reads root's key groups afresh;
// `state.group` and `state.browserKey` (step 1) carry the group and the key later steps compare against.
import type { KeyGroupView, Workspace } from '@evmb/workspace'
import { short } from '../theme'
import { reading, same } from './rootMovesToAWallet'
import type { Check, Walkthrough } from './types'

const CHAIN = 'root'
const noGroup = { pass: false, why: 'No key group was recorded: go back to step 1.' }

/** step 1's group as read now: why it can't be read when it wasn't recorded or isn't listed any more */
async function recorded(ws: Workspace, state: Record<string, string>): Promise<KeyGroupView | { pass: false; why: string }> {
  if (!state.group) return noGroup
  const g = (await ws.keyGroups(CHAIN)).find((g) => same(g.address, state.group))
  return g ?? { pass: false, why: `Root no longer lists the key group at ${short(state.group)}.` }
}
/** passes once step 1's group holds a key from `wallet` */
const holds = (wallet: string, label: string): Check => reading(async ({ ws, state }) => {
  const g = await recorded(ws, state)
  if ('pass' in g) return g
  const k = g.keys.find((k) => ws.walletOf(k) === wallet)
  return k ? { pass: true, why: `“${g.name}” has ${short(k.key)} from ${label}.` } : { pass: false, why: `“${g.name}” has no key from ${label} yet.` }
})

export const keyGroupsAcrossWallets: Walkthrough = {
  id: 'key-groups-across-wallets',
  title: 'Key groups across wallets',
  summary: 'A key group on root starts with this browser’s key, adds the simple wallet’s and a pasted one, then the simple wallet removes this browser’s key.',
  steps: [
    {
      id: 'create-group', title: 'Create a key group with a This browser key', go: 'key-groups',
      text: 'Only Root’s admin can create key groups: this browser’s key must be in Root’s me (as after Root moves to a wallet). On Root’s Key groups, New key group: give it a name and, as its first key, one of This browser’s keys.',
      // the first check, when the step opens, notes the groups already there: only a group created since passes
      check: reading(async ({ ws, state }) => {
        const gs = await ws.keyGroups(CHAIN)
        if (state.groupsBefore === undefined) state.groupsBefore = gs.map((g) => g.address.toLowerCase()).join(',')
        const before = new Set(state.groupsBefore.split(','))
        for (const g of gs) {
          const k = g.name !== 'me' && !before.has(g.address.toLowerCase()) && g.keys.find((k) => ws.walletOf(k) === 'this-browser')
          if (!k) continue
          state.group = g.address
          state.browserKey = k.key
          return { pass: true, why: `“${g.name}” starts with ${short(k.key)} from This browser.` }
        }
        return { pass: false, why: 'No new key group with a This browser key yet.' }
      }),
    },
    {
      id: 'add-simple-wallet-key', title: 'Add a Simple wallet key', go: 'key-groups',
      text: 'Open the simple wallet (localhost:5181). Open the group, Add key from Simple wallet, signed with This browser.',
      check: holds('simple-wallet', 'Simple wallet'),
    },
    {
      id: 'add-pasted-key', title: 'Add a key by copy and paste', go: 'key-groups',
      text: 'In the group, Add key from Copy and paste: paste an address or public key, signed with This browser.',
      check: holds('manual', 'Copy and paste'),
    },
    {
      id: 'remove-browser-key', title: 'Remove the This browser key, signed through the Simple wallet', go: 'key-groups',
      text: 'In the group, remove the This browser key from step 1, signed with Simple wallet. Approve in Simple wallet.',
      check: reading(async ({ ws, state }) => {
        if (!state.browserKey) return noGroup
        const g = await recorded(ws, state)
        if ('pass' in g) return g
        return g.keys.some((k) => same(k.key, state.browserKey))
          ? { pass: false, why: `“${g.name}” still has ${short(state.browserKey)}.` }
          : { pass: true, why: `${short(state.browserKey)} is gone from “${g.name}”.` }
      }),
    },
  ],
}
