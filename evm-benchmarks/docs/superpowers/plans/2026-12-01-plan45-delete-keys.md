# Plan 45: Delete This browser's keys — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A key in This browser can be opened in a detail drawer and deleted, with a confirm; the last key can't be.

**Architecture:** `@evmb/keys` gains `KeyPersistence.remove(address)` and `BrowserKeyVault.remove(a)` (locks it first). The app opens This browser's key rows in the existing `Drawer` (plan 43b) with **Delete key**; only the wallet the app built from its key store gets the action (no change to the shared `Wallet` interface, plan 37's rule).

**Tech Stack:** TypeScript, IndexedDB, React, `bun:test`.

**Spec (short design, approved by Aaron 2026-12-01, without Export):**
- Rows of This browser's Keys table open a drawer: full address with copy, protection, added, the key groups it's in on the selected chain.
- **Delete key** (danger) → confirm `Delete <short>? This browser forgets it for good — it can't be recovered, and anything only this key can sign for (for example a chain where it's the only admin) stops working.` plus, when the key is in key groups on the selected chain, `It's in <group>, <group> on <chain>.`
- The last key can't be deleted: Delete disabled with `This browser needs at least one key.`
- Deleting "You" makes the first remaining key "You".
- The key is locked (its unlocked signer dropped) before it's removed from storage.
- Only This browser; no Export.

## Global Constraints

- Copy exactly as in the Spec block above; button label `Delete key`; confirm action `Delete`.
- `KeyPersistence.remove(address: Address): Promise<void>` — removes the stored key (case-insensitive address); no-op when absent. Implemented by every `KeyPersistence` (IndexedDB and memory, and any test fakes).
- `BrowserKeyVault.remove(a: Address): Promise<void>` — drops its cached signer and ready state, then `persistence.remove(a)`; never prompts.
- No change to `Wallet` / `KeyGenerator` / `KeyStore` in `@mychain/signer`.
- Tests one file at a time; no servers on 5173/5174/8080. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `docs/board/board.md` or unrelated files.

## Review Focus

1. Deleting the unlocked "You" → no prompt; "You" becomes the first remaining key; signing with the deleted key afterwards fails with `KeyNotFound` (Tasks 1, 2).
2. Deleting with one key left is impossible from the UI (Task 2).
3. Two tabs: deleting in one, the other's next use of that key fails cleanly (KeyNotFound), not a crash (Task 1).

---

### Task 1: keys: remove

**Files:** Modify `packages/keys/src/types.ts`, `packages/keys/src/browserKeyVault.ts`, the IndexedDB and memory persistence files in `packages/keys/src/`, any other `KeyPersistence` implementations in the repo (grep); Test `packages/keys/test/keys.test.ts`.
- [ ] **Step 1: Failing tests:** remove a held key → `list()` omits it, `hasKey` false, `resolve` → `KeyNotFound`; remove while unlocked → `isOpen` false and no `ask`; remove an absent key → no-op; case-insensitive.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** `keys.test.ts`, `passkey.test.ts`, and wallet-local `local.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(keys): remove a key`.

### Task 2: App: key drawer with Delete key

**Files:** Modify `packages/app/src/wallets/WalletsPage.tsx` (rows selectable → `Drawer` for the wallet the app owns), `packages/app/src/state.tsx` (`removeKey(a)`: vault remove, refresh held, switch "You" when needed), `packages/app/src/App.tsx` (wire only for This browser); Create `packages/app/src/wallets/KeyDetail.tsx` if it keeps WalletsPage small; Docs `packages/app/README.md`; Test `packages/app/test/wallets.test.ts`.
- [ ] **Step 1: Failing tests:** the drawer shows address + copy, protection, groups; `Delete key` disabled with `This browser needs at least one key.` when one key; the confirm copy with and without groups; a pure `afterRemove(held, me, removed)` → the new "You".
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** `wallets.test.ts`, `walkthrough.test.ts`, `shell.test.tsx`, `table.test.tsx`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): delete a key from This browser`.
