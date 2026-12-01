# Key groups link to what they control — design (short)

Date: 2026-12-01 · Status: draft for approval · Plan 49 · (t-209's Contacts part waits — Aaron)

## Intent

Aaron: "a clear linkage from the wallet-owned keys, to then be able to add that to a 'key group' which controls the
'key entry' smart contract … a 'Key Group' can show the groups it controls (i.e. Key Entries), and an 'edit' link on a
key to create or update its entry in the key entries contract." The flow from empty: choose (or create) a wallet key at
New chain → the chain gets `admins` with that key and Key entries governed by `admins` → URL routing and O(1) contract
queries let the UI show the links between key groups, key entries, and later policies and identities.

## Goals

- **O(1) "what does this group control?"** `Policy` keeps a reverse index: `rulesFor(IAllows keySet) → Rule[]`, maintained by
  `setRule` / `clearRule` (a rule moved from one key set to another leaves the first's list). One read per group; the
  list is that group's rules only. `ruleOf(target, action)` (already O(1)) answers "who governs this contract?".
- **Key group view — "Controls"**: the group's rules as rows: the contract (its app label, linked to that app), the action
  (`write`, `read`, or the function name for a selector rule), and `all contracts` for the chain-wide rule. Empty: `This
  group doesn't control any contracts.`
- **"Edit entry" on each member row** of a key group (and in the member drawer): opens the Key entries app with that key
  selected (`sel`). Key entries' drawer, for a key with no entry, offers **Register** (the existing form, prefilled with
  the key and the wallet that holds it); with an entry, **Edit**.
- **"Governed by"** under the title of a policy-guarded contract's app (Key entries today; Policy itself; later others):
  `Governed by admins` linked to that key group; `Governed by 0x…` when the rule points at a key set that isn't a listed
  group; nothing when no rule.
- **New chain picker: "＋ New key"** next to the Key select when the chosen wallet can generate (This browser): makes a
  key with the remembered protection and selects it.
- **Docs**: ADR-0044; architecture's entities note the reverse index and the links.

## Non-goals

- Contacts from contract data; "you" by an O(1) on-device check (t-209, later).
- Identity (plan 39), editing policy rules in the UI.

## Approaches

- **A. A reverse index in Policy (chosen, Claude's call: Aaron asked for O(1) contract queries).** One read per group;
  needs a fresh local deploy (Policy changes).
- **B. Scan `rules()` in the app and group by key set.** No contract change, but O(rules) per view.

## Claude's calls

- Selector rules show the function name from the target's ABI when known, else the 4-byte selector.
- "Edit entry" is shown to everyone; the drawer's actions carry plan 44's disabled-with-reason when the user can't write.
