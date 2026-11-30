# Plan 38c: Sign in — reads never ask for a key — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opening the app never prompts; reads of cloud chains wait for an explicit Sign in; actions still unlock as
part of their click.

**Architecture:** The key vault reports whether a key is open without prompting and announces locks. The workspace's
signed client refuses to unlock (`SignInNeeded`); each action method unlocks first, explicitly. The app shows Sign in.

**Tech Stack:** Bun, TypeScript, viem, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-sign-in-design.md`](../specs/2026-11-30-sign-in-design.md)

## Global Constraints

- `KeyVault` gains optional `isOpen?(a: Address): Promise<boolean>`. A vault without it: the workspace behaves as today (no `SignInNeeded`).
- `BrowserKeyVault.isOpen(a)`: true when a decrypted signer is cached or the key's `ref.mechanism` is `none`; false for an unknown key; never prompts. `BrowserKeyVault({ …, onLock?: () => void })` called on `lock()` (explicit and idle). Idle stays 15 minutes.
- `export class SignInNeeded extends Error` in `@mychain/workspace`, message `Sign in to read.`
- Copy: app bar button `Sign in`; in place of a stopped read `Sign in to read <chain name>.` with a `Sign in` button; unlock purpose `Sign in`.
- Actions (every public Workspace method that submits, installs, deploys, creates a chain, registers/updates/removes, grants or revokes) unlock "You" with their own purpose before their first signed request, so they prompt exactly as today. Local chains' reads don't sign and work signed out.
- Local only; no servers on 5173/5174/8080 in tests. Tests one file at a time (`cd packages/<p> && bun test <file>`). Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, root `package.json`, `Makefile`, `bun.lock`, `docs/*/card.json`, `_site/`, `welive.here/`.

## Review Focus

1. Opening the app with a passphrase or passkey "You" → no prompt; root's reads show Sign in; `isIssuer` false until signed in (Tasks 2, 3).
2. An action started while signed out (e.g. Add key on a cloud chain) → one prompt as part of the click, then it succeeds; it never fails with `SignInNeeded` midway because it read first (Task 2).
3. Idle lock while the app is open → app bar shows Sign in again; nothing prompts until a click (Tasks 1, 3).
4. A `none` "You" → never signed out; no Sign in button (Tasks 1, 3).
5. Live updates (subscribe) after an idle lock → stop quietly with Sign in shown, not an endless prompt or error loop (Tasks 2, 3).

---

### Task 1: keys: isOpen and onLock

**Files:** Modify `packages/keys/src/types.ts`, `packages/keys/src/browserKeyVault.ts`; Test `packages/keys/test/keys.test.ts`.
**Interfaces — Produces:** `KeyVault.isOpen?`, `BrowserKeyVault.isOpen(a)`, `onLock` option (Global Constraints).
- [ ] **Step 1: Failing tests:** `isOpen` false for a locked passphrase key, true after a `withSigner`, false after `lock()`; true for a `none` key with no unlock; false for an unknown address; `isOpen` never calls `ask`; `onLock` fires on `lock()` and on the idle timer (`idleLockMs: 10`).
- [ ] **Step 2:** `cd packages/keys && bun test test/keys.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `keys.test.ts`, `passkey.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(keys): isOpen and onLock`.

### Task 2: workspace: reads refuse to unlock; actions unlock first

**Files:** Modify `packages/workspace/src/workspace.ts` (and `index.ts` export); Test `packages/workspace/test/signin.test.ts` (new, on `harness.ts`).
**Interfaces:** Consumes Task 1. Produces `SignInNeeded`; `client(purpose)` signs only when `keys.isOpen?.(me) !== false`, else throws `SignInNeeded` (no `resolve` call); a private `unlock(purpose)` (`resolve(me, purpose).withSigner(async () => {})`) that action methods call first.
- [ ] **Step 1: Failing tests** (a vault whose `ask` counts calls and starts locked):
  - reads on a cloud chain (`contracts`, `keyGroups`, `keyEntries`, `isIssuer`, `getApi`, `events`) → reject `SignInNeeded` (`isIssuer` → false), `ask` called 0 times;
  - a local chain's `contracts` / `keyGroups` work locked;
  - `addKey` on a cloud chain while locked → `ask` once, succeeds (Review Focus 2); likewise `registerKey`, `install`;
  - after any unlock, reads work with no further `ask`;
  - a vault without `isOpen` → reads unlock as today.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** Grep every `this.client(` and every public method; each action calls `unlock(purpose)` first. Live sync: a `SignInNeeded` while resubscribing stops the sync and reports state `signed-out` via `onState` instead of retrying.
- [ ] **Step 4:** Run `signin.test.ts`, `keyentries.test.ts`, `keygroups.test.ts`, `identity.test.ts`, `actions.test.ts`, `install.test.ts`, `workspace.test.ts`, `onboarding.test.ts`, `access.test.ts`, `calls.test.ts`, `api.test.ts`, `shared.test.ts` one at a time → PASS.
- [ ] **Step 5: Commit** `feat(workspace): reads wait for sign-in; actions unlock first`.

### Task 3: App: Sign in

**Files:** Modify `packages/app/src/state.tsx` (`signedIn`, `signIn()`; vault `onLock` → re-check), `packages/app/src/shell/AppBar.tsx` (Sign in button when `!signedIn`), `packages/app/src/App.tsx` (a stopped read shows the notice and re-reads after sign-in; `isIssuer` re-checked after sign-in), `packages/app/src/chains/view.ts` or the shared error copy (`SignInNeeded` → `Sign in to read <chain>.`); Test `packages/app/test/shell.test.tsx` and a new `packages/app/test/signin.test.ts` for the copy helper; Docs: `packages/app/README.md`, `docs/adr/decisions.md` (ADR-0036: reads never prompt; explicit sign-in), `docs/board/board.md` (browser-check card, next free `t-` id, Doing; Backlog card "Sign in approves a session key").
**Interfaces:** Consumes Tasks 1–2. Produces `AppState.signedIn: boolean`, `AppState.signIn(): Promise<void>`.
- [ ] **Step 1: Failing tests:** the copy helper maps `SignInNeeded` to `Sign in to read <name>.`; AppBar renders `Sign in` when `signedIn` is false and not when true.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** `signedIn` = `isOpen(me)` (re-checked on `me` change, after any unlock, and on `onLock`); `signIn` runs `unlocked(() => store.resolve(me, 'Sign in').then(s => s.withSigner(async () => {})))`, then bumps the reread counters and re-runs `isIssuer`.
- [ ] **Step 4:** Run `shell.test.tsx`, `signin.test.ts`, `wallets.test.ts`, `walkthrough.test.ts`, `identity.test.tsx`, `chains.test.tsx`, `keyentries.test.ts` one at a time; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): Sign in; opening the app never prompts` and `docs: sign in (ADR-0036)`.
