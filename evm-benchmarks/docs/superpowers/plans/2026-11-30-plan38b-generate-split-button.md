# Plan 38b: Generate as a split button — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One-algorithm wallets show the algorithm as text; This browser's Generate is a split button whose menu
picks the protection (with icons); the New key modal goes.

**Architecture:** App-only. `state.tsx` holds the chosen protection (remembered); This browser's `local.generate`
uses it instead of opening `NewKeyDialog`. `WalletPage` gets an optional `protection` prop that turns Generate into a
split button.

**Tech Stack:** React, TypeScript, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-generate-split-button-design.md`](../specs/2026-11-30-generate-split-button-design.md)

## Global Constraints

- Menu items: `Passkey`, `Passphrase`, `Nothing`; key-list labels stay `Passkey`, `Passphrase`, `No protection`. Default `passphrase`; remembered under localStorage key `protect-with` (every access in try/catch).
- Passkey disabled when `typeof PublicKeyCredential === 'undefined'`.
- No change to `Wallet` / `KeyGenerator` / `LocalKeys`. No branching on wallet ids in `WalletsPage`; App passes `protection` only for the This browser wallet it built.
- Local only; no servers on 5173/5174/8080 in tests. Tests one file at a time. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, root `package.json`, `Makefile`, `bun.lock`, `docs/*/card.json`, `_site/`, `welive.here/`.

## Review Focus

1. Cancelling the passphrase prompt or passkey sheet after a split-button Generate → `Cancelled.`, no key, button usable again.
2. localStorage throwing (private mode) → default Passphrase, no crash.
3. The menu closes on choose, on Escape and on an outside click; it is keyboard reachable (`aria-haspopup`, `role="menu"`).

---

### Task 1: App: algorithm label, Generate split button, icons

**Files:** Create `packages/app/src/keys/ProtectionIcon.tsx`, `packages/app/src/keys/GenerateButton.tsx`; Modify `keys/protection.ts` (remembered choice helpers), `keys/NewKeyDialog.tsx` → keep only `ProtectionPicker` (rename file to `ProtectionPicker.tsx`, update imports), `keys/ImportKeyDialog.tsx` (icons in the radio), `state.tsx` (`protection`, `setProtection`; `local.generate` uses it, no `generateAsk`), `App.tsx` (drop `NewKeyDialog`; pass `protection` to This browser's `WalletPage`), `wallets/WalletsPage.tsx` (fixed algorithm label; split button when `protection` given; icon before key labels); Test `packages/app/test/wallets.test.ts`.

**Interfaces — Produces:**
```ts
loadProtection(): Mechanism            // localStorage 'protect-with' if a valid Mechanism, else 'passphrase'; never throws
saveProtection(m: Mechanism): void     // never throws
ProtectionIcon({ m: Mechanism; size?: number })
GenerateButton({ value: Mechanism; onChange(m: Mechanism): void; onGenerate(m: Mechanism): void; busy: boolean })
WalletPage prop: protection?: { value: Mechanism; onChange(m: Mechanism): void }
```
- [ ] **Step 1: Write the failing tests:** `loadProtection` default, valid stored value, invalid stored value, and a throwing `localStorage` → `'passphrase'`; `saveProtection` with a throwing `localStorage` doesn't throw.
- [ ] **Step 2:** `cd packages/app && bun test test/wallets.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Menu in `ProfileMenu`'s style (`S.menu`, `S.menuItem`, `role="menuitem"`), ✓ on the current one, closes on choose / Escape / outside click. Choosing an item calls `onChange(m)` then `onGenerate(m)`.
- [ ] **Step 4:** Run `wallets.test.ts`, `walkthrough.test.ts`, `identity.test.tsx`, `shell.test.tsx` one at a time; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): Generate as a split button; algorithm as a label`.
- [ ] **Step 6: Docs:** `packages/app/README.md` (This browser's Generate), board card for the browser check (next free `t-` id, Doing). Commit `docs: Generate split button`.
