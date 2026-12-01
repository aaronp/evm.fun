# Plan 48: New chain — choose who governs it — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New chain asks which wallet and key govern the chain; `admins` holds that key; its Key entry records the
chosen wallet and name; no silent `This browser` entry.

**Architecture:** `createChain` takes the chosen governor. The bootstrap block is sent by "You" as today, with
`admins` created for the chosen key; the chosen key's Key entry is a signed action (`act`, EIP-712) produced through
the chosen wallet's grant before the block is built, then sent inside the block. The app's New chain form adds the
wallet → key picker and a name.

**Tech Stack:** TypeScript, viem, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-12-01-new-chain-governed-by-design.md`](../specs/2026-12-01-new-chain-governed-by-design.md)

## Global Constraints

- `createChain(name: string, desc: string, gov?: { wallet: string; key: Address; name: string }): Promise<ChainRecord>` — `gov` omitted = the default wallet and "You" with name = that wallet's label (keeps existing callers).
- Block contents (one block, all or nothing, sent by "You"): ChainAccess, Aliases, `admins` = `KeyGroup(gov.key, salt)`, `policy` (bootstrap "You"), `keys` (KeyEntries), `setRule(0, WRITE, admins)`, ChainAccess `setAdmin(admins)`, then the chosen key's entry `register(gov.key, publicKey | 0x, 'secp256k1', gov.name, gov.wallet)` as `keys.act(action, sig)` signed by `gov.key` through `gov.wallet`. When `gov.key` is held by This browser the signature comes from the key store directly (no popup).
- A cancelled wallet approval → `createChain` rejects with the wallet's cancel and saves nothing.
- New chain form copy: section `Governed by`; fields `Wallet`, `Key`, `Name for this key`; default selection the default wallet and "You", name defaulting to the wallet's label.
- Tests one file at a time; no servers on 5173/5174/8080. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md` (Aaron has staged edits).

## Review Focus

1. Governed by a key in another wallet (a test wallet standing in for the popup): `admins` = that key, the entry's wallet = that wallet's id, "You" is neither a member nor an admin afterwards (Task 1).
2. Cancel in the chosen wallet → no chain saved, no partial record (Task 1).
3. Default (no `gov`) behaves as today except the entry's name is the wallet label (Task 1).
4. A popup wallet must be primed in the click: picking it in the form connects it; Create works without a second click (Task 2).

---

### Task 1: Workspace: createChain governed by a chosen key

**Files:** Modify `packages/workspace/src/workspace.ts` (`createChain`, reuse `signedThrough`/the wallet grant path to sign the `register` act for `keys`); Test `packages/workspace/test/keyentries.test.ts` or a new `packages/workspace/test/govern.test.ts`.
- [ ] **Step 1: Failing tests:** Review Focus 1–3 (the harness's registered wallets; a second wallet holding key B): `keyGroups` `admins` = [B]; `keyEntries` B's walletId = the second wallet's id, name as given; `adminOf` for "You" → not ok, for B → ok; cancel → `chains()` unchanged.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** Run the new test plus `keyentries`, `workspace`, `admin`, `samechain`, `identity`, `install` → PASS.
- [ ] **Step 5: Commit** `feat(workspace): a new chain is governed by the key you choose`.

### Task 2: App: Governed by in the New chain form; docs

**Files:** Modify `packages/app/src/chains/NewChainModal.tsx` (Governed by: wallet → key picker as Add key uses — `useKeyPicker`/IdentityCard's picker — and the name), `packages/app/src/App.tsx` (~418 pass `gov`; prime the popup wallet in the click); Docs `packages/app/README.md`, `packages/workspace/README.md`, `docs/architecture.md` (bootstrap paragraph), `docs/adr/decisions.md` (ADR-0043: the governor is chosen; the sender gains no power); Test `packages/app/test/chains.test.tsx`.
- [ ] **Step 1: Failing tests:** the form renders `Governed by` with `Wallet`, `Key`, `Name for this key`, defaults to the default wallet, "You" and the wallet's label; submit passes `{ wallet, key, name }`.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** Run `chains.test.tsx`, `identity.test.tsx`, `wallets.test.ts`, `walkthrough.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): choose who governs a new chain` and `docs: a new chain's governor is chosen (ADR-0043)`.
