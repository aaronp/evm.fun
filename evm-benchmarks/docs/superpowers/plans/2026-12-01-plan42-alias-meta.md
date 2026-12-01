# Plan 42: Labels, icons and order in Aliases — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each installed contract can be given a label, an icon and a position, kept on chain in Aliases; the app shows
them everywhere it names or lists a contract.

**Architecture:** Aliases stores a per-alias meta string (JSON); the workspace reads it with the contracts list (one
extra call) and writes it as the chain admin; the app sorts by position, shows label and icon, and edits them from the
gear menu.

**Tech Stack:** Solidity, TypeScript, viem, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-contract-apps-design.md`](../specs/2026-11-30-contract-apps-design.md) — section "Plan 42 — display metadata in Aliases" (approved 2026-11-30), and its line on per-instance metadata.

## Global Constraints

- Aliases: `meta(string name) external view returns (string memory)`, `setMeta(string name, string meta) external onlyAdmin` (unknown name reverts `no such alias`), `metas() external view returns (string[] memory)` in `all()` order. `all()` and the `Alias` struct keep their shape. Removing an alias clears its meta (swap-and-pop keeps metas aligned with `all()`). Plan 50's `joined/left/groupsOf` unchanged.
- Meta JSON: `{ "label"?: string, "icon"?: string, "position"?: number }`. Unknown keys are kept as they are when the app writes; invalid JSON reads as `{}`.
- `icon` is one of the app's type icon ids (the keys of `TYPES` in the app's catalogue); anything else shows the kind's icon.
- Order: lower `position` first; contracts without one follow, in Aliases order. The same order drives the Contracts grid (an app sits where its first contract sits) and a collection's rows.
- Workspace: `ContractView` gains `meta: { label?: string; icon?: string; position?: number }` (always present; `{}` when none or when `metas()` can't be read). `setMeta(id: string, name: string, meta: { label?; icon?; position? }): Promise<void>` and `move(id: string, name: string, dir: -1 | 1): Promise<void>` (swaps positions with the neighbour in the current order, assigning positions to both; one block) — as the chain admin, the same path `register`/uninstall use; same on every chain.
- Chains whose Aliases has no `metas()` keep working: no meta, labels are alias names, and the gear item is hidden. No refusal message.
- The label is shown wherever the app names an installed contract: grid card, app title and breadcrumb, collection rows, Controls and Governed by links, "In key groups" and Used on links. The alias stays the URL key and the workspace's lookup name.
- Copy: gear item `Rename, icon & position`; dialog fields `Label`, `Icon`; arrows `aria-label="Move up"` / `"Move down"` beside the opened app's title (admin only, disabled at the ends).
- Aliases changes → fresh local deploy (`make clear-local`, `make dev-services`). Tests one file at a time; no servers on 5173/5174/8080; never wrangler login/deploy. Commits `git commit --only -m "…" -- <paths>` (git add new files first), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md`.

## Review Focus

1. Removing an alias in the middle keeps `metas()` aligned with `all()` (Task 1).
2. `move` at the first/last position is a no-op (or refused) and never writes; moving down then up restores the order (Task 1).
3. An old Aliases (no `metas()`): `contracts()` still lists every contract with `meta: {}`; the app hides the gear item (Tasks 1, 2).
4. Renaming `admins` changes what the grid, breadcrumb, Controls and Key entries' "In key groups" show, but links still use `admins` (Task 2).

---

### Task 1: Contracts and workspace: meta, metas, setMeta, move

**Files:** `packages/contracts/src/Aliases.sol` (+ artifacts), contracts test covering Aliases; `packages/workspace/src/workspace.ts`; test `packages/workspace/test/meta.test.ts` (new).
- [ ] Failing tests: Review Focus 1–3 (workspace side); `setMeta` by a non-admin reverts. Run → FAIL. Implement. Run the Aliases contracts test, `meta`, `keyuse`, `samechain`, `install`, `workspace` → PASS. Commit `feat: contracts carry a label, icon and position in Aliases`.

### Task 2: App: labels, icons, order; edit them; docs

**Files:** app `apps/AppsPage.tsx`, `apps/group.ts`, `apps/AppView.tsx`, `apps/GearMenu.tsx`, `apps/CollectionView.tsx`, `keygroups/KeyGroupView.tsx`, `keyentries/KeyEntriesCard.tsx`, `wallets/KeyDetail.tsx` (Used on), `App.tsx`; a small meta dialog; docs ADR-0046, architecture, READMEs (contracts, workspace, app).
- [ ] Failing tests: sorted grid and collection rows; label and icon on the card and title; gear item present only when meta is readable; the dialog's fields; Move up/down disabled at the ends; Review Focus 4. Run → FAIL. Implement. Run `apps`, `appview`, `group`, `keygroups`, `keyentries`, `wallets`, `walkthrough`; `bun run build` → PASS. Commit `feat(app): rename, icon and order for installed contracts` and `docs: display metadata in Aliases (ADR-0046)`.
