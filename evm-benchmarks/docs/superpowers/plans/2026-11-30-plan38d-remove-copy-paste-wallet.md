# Plan 38d: Remove the Copy and paste wallet — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app no longer has a "Copy and paste" wallet; pasting an address to add a key still works.

**Architecture:** App-only deletion plus docs.

**Tech Stack:** React, TypeScript, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-remove-copy-paste-wallet-design.md`](../specs/2026-11-30-remove-copy-paste-wallet-design.md)

## Global Constraints

- Wallets registered by `appWallets`: `this-browser` ("This browser") and `simple-wallet` ("Simple wallet") only.
- A pasted key in Add key / New key group / Register key records wallet id `''`.
- No change to `@mychain/signer`, `@mychain/wallet-local`, `@mychain/wallet-window`, or contracts.
- Tests one file at a time; no servers on 5173/5174/8080. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>` (include deleted paths), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, root `package.json`, `Makefile`, `bun.lock`, `docs/*/card.json`, `_site/`, `welive.here/`. `docs/board/board.md` has the user's uncommitted edits: don't `git commit --only` it — leave the card to the controller.

## Review Focus

1. Add key with a pasted address while the wallet select shows This browser → the entry's wallet is `''`, not `this-browser` (Task 1).
2. A group key recorded with wallet `manual` → listed with wallet `manual`, Sign with still offered through the default wallet, no crash (Task 1).
3. No leftover references: `grep -rn "manual'\|Copy and paste\|WalletPrompt\|SignDialog\|walletAsk" packages/app/src` finds nothing wallet-related (Task 1).

---

### Task 1: App: remove the wallet; docs

**Files:** Delete `packages/app/src/wallets/WalletPrompt.tsx`, `packages/app/src/identity/SignDialog.tsx` (and `packages/app/test/sign.test.tsx` if it only covers them); Modify `packages/app/src/wallets/wallets.ts`, `state.tsx`, `App.tsx`, `walkthrough/keyGroupsAcrossWallets.ts`, `identity/IdentityCard.tsx` (pasted key → wallet `''`), tests that build `appWallets` or expect three wallets (`wallets.test.ts`, `walkthrough.test.ts`, `keygroups.test.ts`, `identity.test.tsx`, contacts tests if they reference it); `packages/app/README.md`, `docs/architecture.md`, `docs/adr/decisions.md` (ADR-0037).
- [ ] **Step 1: Failing tests:** `appWallets` lists exactly `this-browser`, `simple-wallet`; the key picker's pasted-key result carries wallet `''` (Review Focus 1); a key with wallet `manual` maps through `keyRows`/`entryRows` without error and shows `manual` (Review Focus 2).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** the deletions.
- [ ] **Step 4:** Run `wallets.test.ts`, `walkthrough.test.ts`, `keygroups.test.ts`, `keyentries.test.ts`, `identity.test.tsx`, `shell.test.tsx`, `approve.test.tsx`, `contacts.test.tsx`, `contact-detail.test.tsx`, `contact-access.test.tsx` one at a time; `bun run build`; the Review Focus 3 grep → PASS / empty.
- [ ] **Step 5: Commit** `refactor(app): remove the Copy and paste wallet` and `docs: remove the Copy and paste wallet (ADR-0037)`.
