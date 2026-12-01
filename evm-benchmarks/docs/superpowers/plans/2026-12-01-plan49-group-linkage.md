# Plan 49: Key groups link to what they control — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A key group shows the contracts it controls (one contract read), each member links to its Key entry, governed
contracts say who governs them, and New chain can make a key.

**Architecture:** `Policy` gains a reverse index `rulesFor(keySet)`. The workspace exposes `controls` and `governedBy`.
The app adds a Controls section and "Edit entry" links to the key group view, Register-from-selection in Key entries,
a "Governed by" line in the app view header, and "＋ New key" in New chain's picker.

**Tech Stack:** Solidity (packages/contracts build), TypeScript, viem, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-12-01-group-linkage-design.md`](../specs/2026-12-01-group-linkage-design.md)

## Global Constraints

- `Policy.rulesFor(IAllows keySet) external view returns (Rule[] memory)` — the rules whose key set is `keySet`, kept in sync by `setRule` (insert, move between key sets, replace) and `clearRule` / `setRule(…, 0)` (remove). O(1) to read (no scan of all rules). Existing `rules()`, `ruleOf`, `allows`, lock-out and bootstrap behaviour unchanged.
- Workspace: `controls(id: string, keySet: Address): Promise<ControlView[]>` with `ControlView = { target: Address; alias?: string; action: Hex; label: string }` (`label`: `write`, `read`, the function name for a selector when the target's ABI is known, else the 4-byte hex; target `0x000…0` → alias `all contracts`); `governedBy(id: string, contract: Address): Promise<{ keySet: Address; alias?: string } | null>` from `ruleOf(contract, WRITE)` (null when zero or no policy).
- Copy: section `Controls`; empty `This group doesn't control any contracts.`; member link `Edit entry`; header line `Governed by <alias>` (alias linked to its app) or `Governed by <short address>`; New chain button `＋ New key`.
- "Edit entry" navigates with the existing URL nav: `app` = Key entries' app (its alias, a single), `sel` = the key (lowercase).
- Key entries drawer for a `sel` with no entry: shows the key and **Register** (opens the existing Register form prefilled with the key, and the wallet that holds it when known); plan 44's disabled-with-reason applies.
- Policy changes → fresh local deploy (`make clear-local`, `make dev-services`). No migration.
- Tests one file at a time; no servers on 5173/5174/8080; never wrangler login/deploy. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md` (Aaron has staged edits).

## Review Focus

1. A rule moved from group A to group B (setRule same target/action) → A's `rulesFor` no longer lists it, B's does; a cleared rule leaves no stale entry (Task 1).
2. A new chain: `controls(admins)` lists the chain-wide WRITE rule as `all contracts · write`; Key entries shows `Governed by admins` (chain-wide rule resolves via `ruleOf`) (Tasks 2, 3).
3. "Edit entry" for a member with no entry → Key entries with the drawer on that key offering Register; with an entry → Edit (Task 3).
4. `＋ New key` in New chain makes a This browser key and selects it as the governor; cancelling the protection prompt leaves the selection unchanged (Task 3).

---

### Task 1: Contracts: Policy's reverse index

**Files:** Modify `packages/contracts/src/Policy.sol`, `packages/contracts/artifacts/*` (rebuild with `cd packages/contracts && bun run build`); Test `packages/contracts/policy.test.ts`.
- [ ] **Step 1: Failing tests:** Review Focus 1; `rulesFor` after set / replace / move / clear / `setRule(…,0)`; a chain-wide rule appears under its key set.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement** (index per key set with swap-and-pop, as `_rules` does). **Step 4:** Run `policy.test.ts`, `keyentries.test.ts`, `contracts.test.ts` → PASS; also `cd packages/workspace && bun test test/keyentries.test.ts` (Policy ABI consumer).
- [ ] **Step 5: Commit** `feat(contracts): Policy indexes rules by key set`.

### Task 2: Workspace: controls and governedBy

**Files:** Modify `packages/workspace/src/workspace.ts`; Test `packages/workspace/test/linkage.test.ts` (new).
- [ ] **Step 1: Failing tests:** Review Focus 2 on a new local chain; a selector rule labelled with the function name; a rule on a key set that isn't a listed group → no alias; `governedBy` null on a contract with no rule and no chain-wide rule.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement** (reads through `onChain`/the policy alias, same on every chain). **Step 4:** Run `linkage.test.ts`, `keyentries.test.ts`, `samechain.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(workspace): what a key set controls, and who governs a contract`.

### Task 3: App: Controls, Edit entry, Governed by, ＋ New key; docs

**Files:** Modify `packages/app/src/keygroups/KeyGroupView.tsx` (Controls section; Edit entry on member rows and in the member drawer), `packages/app/src/keyentries/KeyEntriesCard.tsx` (drawer for a `sel` without an entry → Register prefilled), `packages/app/src/apps/AppView.tsx` (Governed by line), `packages/app/src/chains/NewChainModal.tsx` (＋ New key for a wallet with a generator), `App.tsx` wiring; Docs `docs/adr/decisions.md` (ADR-0044), `docs/architecture.md`, `packages/app/README.md`, `packages/workspace/README.md`, `packages/contracts/README.md`; Tests `packages/app/test/keygroups.test.ts`, `keyentries.test.ts`, `appview.test.tsx`, `chains.test.tsx`.
- [ ] **Step 1: Failing tests:** Controls rows (alias link, `all contracts · write`, empty copy); member rows render `Edit entry` with the Key entries app and `sel`; the Key entries drawer for an unregistered `sel` shows Register prefilled; AppView shows `Governed by admins` linking to the group; New chain renders `＋ New key` for This browser and not for a wallet without a generator.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** Run those files plus `apps.test.tsx`, `identity.test.tsx`, `walkthrough.test.ts`, `wallets.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): key groups show what they control; links between groups, entries and contracts` and `docs: key groups link to what they control (ADR-0044)`.
