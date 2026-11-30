# Plan 43b: Tables with ＋ and a detail drawer — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tables get a round ＋ for their create action and a right-hand detail drawer for a selected row; a key
group's members and Key entries use them.

**Architecture:** The shared `Table` (packages/app/src/keygroups/Table.tsx) gains optional `add` (＋ in the card's
header) and `onSelect`/`selected` (row click); a new `Drawer` component renders the detail panel. Key group members
and Key entries move their actions into the ＋ dialog and the drawer. `sel` joins the URL nav.

**Tech Stack:** React, TypeScript, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-tables-plus-drawer-design.md`](../specs/2026-11-30-tables-plus-drawer-design.md)

## Global Constraints

- ＋ labels (aria-label and tooltip): `New key group`, `New token`, `New HTTP API`, `New <market kind name>`, `Add key`, `Register key`. Disabled while signed out with tooltip `Sign in to add`; absent when the action isn't allowed.
- Key group members columns: `Name`, `Key`, `Wallet`, `Added`. Drawer fields: Name, Address (full, copy), Public key (when known, copy), Wallet, Algorithm, Added, In key groups (links); actions `Remove from group`, `Edit name` (when the signer may write Key entries).
- Key entries drawer: the same fields; actions `Edit`, `Remove` (moved from the row).
- URL: `sel` = the selected row's address (lowercase hex); `formatNav` order `s, on, app, item, panel, sel`, then the rest. Opening the drawer pushes; closing (✕, Escape, Back) clears `sel`.
- `canInstall` re-checks after Sign in (plan 38c's `signins`).
- Tests one file at a time; no servers on 5173/5174/8080. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `docs/board/board.md` or unrelated files.

## Review Focus

1. A `sel` for a key no longer in the group → the drawer stays closed and `sel` is dropped (replace), once the group has loaded.
2. Removing the selected key → the drawer closes, the row goes, the summary count updates.
3. Signed out on a cloud chain → ＋ disabled with `Sign in to add`; after Sign in it enables without a reload.
4. The drawer is keyboard-closable (Escape) and focus moves into it on open.

---

### Task 1: ＋ and the drawer in the shared table; collections

**Files:** Modify `packages/app/src/keygroups/Table.tsx`; Create `packages/app/src/shell/Drawer.tsx`; Modify `packages/app/src/apps/CollectionView.tsx` (＋ instead of the text action), `packages/app/src/App.tsx` (`canInstall` re-checked on `signins`; signed-out state passed so ＋ can disable); Test `packages/app/test/table.test.tsx` (new), `apps.test.tsx`.
**Interfaces — Produces:** `Table<T>` props gain `add?: { label: string; onClick(): void; disabled?: string }` (disabled = tooltip reason) and `onSelect?(r: T): void; selected?(r: T): boolean`; `Drawer({ title, onClose, children })` (right side, ✕, Escape, focus on open, `role="dialog"` `aria-label={title}`).
- [ ] **Step 1: Failing tests:** Table renders a round button with `aria-label="New key group"` in its header when `add` is set, disabled with title `Sign in to add` when `disabled` is set, none otherwise; rows are buttons/clickable with `aria-selected` when `onSelect` is set; Drawer renders its title and a close button; CollectionView shows `New key group` as the ＋.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `table.test.tsx`, `apps.test.tsx`, `appview.test.tsx`, `keyentries.test.ts`, `keygroups.test.ts`, `wallets.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): tables get a ＋ and selectable rows; a detail drawer`.

### Task 2: Key group members and Key entries use them; `sel` in the URL

**Files:** Modify `packages/app/src/keygroups/KeyGroupView.tsx` (members table + ＋ Add key dialog + drawer; replaces its use of `ChainKeysCard`), `packages/app/src/keyentries/KeyEntriesCard.tsx` (row Edit/Remove → drawer; Register key → ＋), `packages/app/src/nav.ts` (`sel`), `packages/app/src/App.tsx` (sel state, drop when missing), `packages/app/src/apps/AppView.tsx` / `kinds.ts` (`AppViewProps` gains `sel?: string; onSel(sel?: string)`); Create `packages/app/src/keygroups/KeyDrawer.tsx`; Test `packages/app/test/keygroups.test.ts`, `keyentries.test.ts`, `nav.test.ts`; Docs `packages/app/README.md`.
**Interfaces:** Consumes Task 1. Produces `KeyDrawer({ key: KeyView | KeyEntryView; groups: { name: string; alias: string }[]; actions: ReactNode; onOpenGroup(alias); onClose })`.
- [ ] **Step 1: Failing tests:** members table renders the four columns with an unregistered name muted; the ＋ is `Add key`; KeyDrawer shows full address and copy, public key when present, the groups as links, `Remove from group`; Key entries rows have no inline Edit/Remove and its drawer has both; `nav` round-trips `sel` in order.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** (Review Focus 1, 2 in App's drop logic and the views' remove handlers).
- [ ] **Step 4:** Run `keygroups.test.ts`, `keyentries.test.ts`, `nav.test.ts`, `appview.test.tsx`, `identity.test.tsx`, `walkthrough.test.ts`, `table.test.tsx`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): key groups and key entries — tables, ＋ and a detail drawer`.
