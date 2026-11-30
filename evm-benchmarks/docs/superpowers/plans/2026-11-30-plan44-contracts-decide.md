# Plan 44: The contracts decide — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every permission the app shows or enforces comes from the chain's contracts, the same on local and deployed
chains; actions you can't take show disabled with the contract's reason; Generate doesn't switch "You".

**Architecture:** The workspace gains one admin check that reads `ChainAccess` on any chain (in-browser dump or the
worker) and names the admin; `canInstall`, deploy and retry use it; `byOther` goes. New chains point ChainAccess at
`admins`. The app turns hidden actions into disabled ones with reasons.

**Tech Stack:** TypeScript, viem, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-contracts-decide-design.md`](../specs/2026-11-30-contracts-decide-design.md)

## Global Constraints

- Copy: `Only members of <group> can add here.`; `Only <short key> can add here.`; `Only members of <group> can change it.`; `Only admins can change key entries.`; `Sign in to add`.
- No permission decision may read `ChainRecord.by`, compare against the chain's creator, or branch on `status === 'local'`.
- New chains: the bootstrap's block includes `ChainAccess.setAdmin(<admins address>)` after `admins` is deployed.
- The worker (packages/node) is unchanged.
- Tests one file at a time; no servers on 5173/5174/8080. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `docs/board/board.md` or unrelated files.

## Review Focus

1. A local chain created by key A, "You" switched to key B (not in `admins`) → ＋ disabled `Only members of admins can add here.`; after adding B to `admins` (signed by A) → enabled (Tasks 1, 2).
2. A chain created before this plan (single-key admin) → the reason names that key; nothing crashes (Task 1).
3. Deploying a local chain as a key that isn't its admin → refused by the same check with the same copy, not "deployed by …" (Task 1).
4. Generate in Wallets → "You" unchanged; the profile menu still lists the new key (Task 2).

---

### Task 1: Workspace: one admin check from ChainAccess; admins governs new chains

**Files:** Modify `packages/workspace/src/workspace.ts`; Test `packages/workspace/test/admin.test.ts` (new), update `install.test.ts`, `workspace.test.ts`, `keyentries.test.ts`, `signin.test.ts` where they rely on `byOther`.
**Interfaces — Produces:**
```ts
export type AdminView = { ok: boolean; admin: Address; group?: string }   // group: the Aliases name of the admin KeyGroup, if listed
adminOf(id: string): Promise<AdminView>          // ChainAccess.isAdmin(me) and admin(), on any chain; signed read on cloud (SignInNeeded while signed out)
canInstall(id: string): Promise<boolean>         // = (await adminOf(id)).ok
adminRefusal(v: AdminView): string               // the Global Constraints copy for "can add here"
```
- [ ] **Step 1: Failing tests:** Review Focus 1 on a local chain (A creates, B not admin → `ok:false, group:'admins'`; A adds B to `admins` → B `ok:true`); a new chain's ChainAccess `admin()` equals its `admins` address; deploy/retry as a non-admin rejects with `adminRefusal`; no code path reads `by` for permission (grep in the test is not needed — assert behaviour).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** Remove `byOther` and its uses; `createChain`'s bootstrap adds `setAdmin(admins)`.
- [ ] **Step 4:** Run `admin.test.ts`, `install.test.ts`, `workspace.test.ts`, `keyentries.test.ts`, `keygroups.test.ts`, `signin.test.ts`, `access.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(workspace): the chain's ChainAccess decides who may install; admins governs new chains`.

### Task 2: App: disabled with a reason, never hidden; Generate keeps "You"; docs

**Files:** Modify `packages/app/src/App.tsx` (hold `AdminView`, pass the reason), `apps/AppsPage.tsx`, `apps/CollectionView.tsx`, `apps/InstallDialog.tsx`, `keygroups/Table.tsx` users (`add.disabled` reason), `keygroups/KeyGroupView.tsx` (member check via the group's `isMember(me)`), `keyentries/KeyEntriesCard.tsx`, `state.tsx` (`added` no longer calls `use(a)`); Docs `packages/app/README.md`, `docs/adr/decisions.md` (ADR-0040: the contracts decide; Claude's calls marked as such); Test `packages/app/test/apps.test.tsx`, `keygroups.test.ts`, `keyentries.test.ts`, `wallets.test.ts`.
- [ ] **Step 1: Failing tests:** CollectionView with `admin: { ok:false, group:'admins' }` renders a disabled ＋ titled `Only members of admins can add here.`; AppsPage's `+ Install` the same; KeyGroupView ＋ disabled `Only members of admins can change it.` when not a member; Key entries ＋ disabled `Only admins can change key entries.` with no policy signer; the Generate path's added-key handler doesn't change `me`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `apps.test.tsx`, `appview.test.tsx`, `keygroups.test.ts`, `keyentries.test.ts`, `wallets.test.ts`, `walkthrough.test.ts`, `identity.test.tsx`, `chains.test.tsx`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): actions you can't take say why; Generate keeps "You"` and `docs: the contracts decide (ADR-0040)`.
