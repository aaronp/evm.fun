# Plan 43a: The Key group app view — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opening a key group app (e.g. `admins`) shows its members as a table with Add key and Remove, not Read & write.

**Architecture:** The `key-group` kind gets a `View`, built from the existing `ChainKeysCard` (members table, Add key form, Sign with) the way `KeyEntriesView` wraps Key entries. First piece of plan 43, brought forward (Aaron, 2026-11-30).

**Tech Stack:** React, TypeScript, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-contract-apps-design.md`](../specs/2026-11-30-contract-apps-design.md) — "Plan 43": *Key group (`admins` and others): members with names from Key entries; Add key and Remove.* Enrichment rule: a key with a Key entry shows its name; an address that is a listed contract links to it.

## Global Constraints

- Columns as `ChainKeysCard` shows them today (key, name, wallet, added), names from Key entries, `unregistered` muted for keys without an entry.
- Add key and Remove use `ws.addKey` / `ws.removeKey` with Sign with from `ws.signers` for the group; the last-key guard's refusal shows as today's copy.
- Works on local and cloud chains (no identity required); `PREDATES` shows as today on an old chain.
- No "Remove group" in the view (Uninstall in the gear covers it; kept names stay refused there).
- Re-reads after each change and calls the view's `refresh` so the grid's summary (`N members`) updates.
- The chain page's Key groups card stays for now (plan 43 decides its fate); no change to it.
- Tests one file at a time; no servers on 5173/5174/8080. Commits: `git commit --only -m "…" -- <paths>` (git add new files first), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `docs/board/board.md` or other unrelated files.

## Review Focus

1. A key group on a local chain → table renders and Add key works (no "Identity needs a cloud chain.").
2. Removing the last key → the contract's refusal shown as copy, the row stays.
3. Switching from one group app to another → no stale rows (AppView is keyed by chain + alias).

---

### Task 1: Key group View

**Files:** Create `packages/app/src/keygroups/KeyGroupView.tsx`; Modify `packages/app/src/apps/kinds.ts` (key-group `View`), `packages/app/README.md` (one line); Test `packages/app/test/keygroups.test.ts` or `appview.test.tsx`.
**Interfaces:** Consumes `AppViewProps { ws; chain; c; open(alias); refresh() }`, `ChainKeysCard` (packages/app/src/identity/IdentityCard.tsx), `ws.keyGroups(id)`, `ws.addKey`, `ws.removeKey`, `ws.signers`, `ws.walletOf`. Produces `KeyGroupView(p: AppViewProps)`.
- [ ] **Step 1: Failing test:** `kinds()`' key-group kind has a `View`; rendering `KeyGroupView`'s presentational part with a group of two keys (one registered `This browser`, one unregistered) shows both rows, the name, `unregistered` muted, and an `Add key` action; no `Remove group`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** (reads like `KeyEntriesView`: live guard, sign-in notice via `readError`, re-read on `signins`).
- [ ] **Step 4:** Run `keygroups.test.ts`, `appview.test.tsx`, `kinds.test.ts`, `apps.test.tsx`, `identity.test.tsx`, `walkthrough.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): key groups open on their members`.
