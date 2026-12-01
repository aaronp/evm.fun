# Plan 52: Drag to reorder, pin to the nav, more icons, colour and fill — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Contracts can be dragged into order, pinned to the nav, and given any Lucide icon with a colour and fill; the
Aliases table links to each contract.

**Architecture:** One workspace call writes a whole order; the meta JSON gains `color`, `style`, `nav`; the app renders
every contract icon through one component and edits it in the Aliases drawer.

**Tech Stack:** TypeScript, React, Lucide (`lucide`), `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-12-01-contract-look-design.md`](../specs/2026-12-01-contract-look-design.md)

## Global Constraints

- Workspace: `ContractView.meta` type gains `color?: string; style?: 'tinted' | 'solid' | 'outline'; nav?: boolean` (unknown keys still kept); `reorder(id: string, names: string[]): Promise<void>` — positions 0..n-1 follow `names` (names not listed keep their relative order after them), only changed positions written, one block, admin path as `move`; same on every chain.
- Icon values: a `TYPES` id or `lucide:<kebab-name>`; unknown → the kind's icon. Colours: `indigo`, `blue`, `green`, `amber`, `red`, `pink`, `teal`, `grey` (map to the app's existing tints/inks); default = the kind's type colours. Style default `tinted`.
- `ContractIcon({ meta, kind, size })` renders every contract icon: grid card, app title, Aliases table and drawer, nav pins. Lucide data is loaded with a dynamic import (its own chunk), only when a Lucide icon is shown or the picker opens; a placeholder of the same size shows meanwhile.
- Drawer copy: `Icon` (search field `Search icons`, results grid), `Colour`, `Fill` (`Tinted`, `Solid`, `Outline`), toggle `Show in nav bar`. Table: a drag handle `aria-label="Drag to reorder"` per row (admin only; hidden without `metas()`); the Name cell links to the contract's app (`place()`).
- Nav: under Contracts, the selected chain's contracts with `nav: true`, in display order, each `ContractIcon` + label, linking to its app; none when no chain or none pinned.
- `lucide` is added to packages/app/package.json; bun.lock changes are left for Aaron (never committed). Tests one file at a time; no servers on 5173/5174/8080. Commits `git commit --only -m "…" -- <paths>` (git add new files first), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md` or `bun.lock`.

## Review Focus

1. `reorder` with the same order writes nothing; moving one name to the front shifts the others and keeps unlisted names after (Task 1).
2. An unknown or removed Lucide name falls back to the kind's icon, never a blank (Task 2).
3. A drop on itself or outside the table changes nothing; a drop updates the grid order too (Task 3).
4. Pinning shows the contract in the nav for that chain only; unpinning removes it; uninstalling a pinned contract removes it (Task 3).

---

### Task 1: Workspace: reorder and the wider meta

**Files:** `packages/workspace/src/workspace.ts`, `packages/workspace/test/meta.test.ts`.
- [ ] Failing tests: Review Focus 1; `setMeta` keeps `color`, `style`, `nav`. Run → FAIL. Implement. Run `meta`, `keyuse`, `install` → PASS. Commit `feat(workspace): reorder contracts in one write; meta keeps colour, fill and nav`.

### Task 2: App: ContractIcon, Lucide picker, colour and fill

**Files:** `packages/app/package.json` (`lucide`), new `packages/app/src/contracts/ContractIcon.tsx` and the picker, `apps/AppsPage.tsx`, `apps/AppView.tsx`, `aliases/AliasesView.tsx`, `apps/MetaDialog.tsx` (MetaFields), `apps/group.ts` (`iconOf` replaced or extended).
- [ ] Failing tests: ContractIcon renders a type icon, a Lucide icon (after load), the fallback for an unknown name, each style and colour; the picker filters by name; Save stores `lucide:<name>`, `color`, `style`. Run → FAIL. Implement. Run `aliases`, `apps`, `appview`, `group`, `kinds`; `bun run build` (check Lucide is its own chunk) → PASS. Commit `feat(app): any Lucide icon, with colour and fill, for a contract`.

### Task 3: App: drag to reorder, pin to the nav, table links; docs

**Files:** `aliases/AliasesView.tsx`, `keygroups/Table.tsx` (an optional drag handle per row), `shell/Nav.tsx`, `App.tsx`; docs ADR-0048, READMEs (workspace, app).
- [ ] Failing tests: handles render for admins only; the drop handler computes the new order and calls `reorder` (unit-test the pure reorder function); Review Focus 3–4 at SSR level; Name links to the contract. Run → FAIL. Implement. Run `aliases`, `apps`, `shell`, `contacts`, `table`, `walkthrough`; `bun run build` → PASS. Commit `feat(app): drag to reorder, pin contracts to the nav, table links` and `docs: contract look and order (ADR-0048)`.
