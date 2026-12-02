# Plan 51: Aliases as an app — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aliases appears in Contracts as an app whose table edits every contract's label, icon and order.

**Architecture:** The bootstrap registers Aliases in itself; the app gains an `aliases` kind with a table view and an
edit drawer built on plan 42's meta API.

**Tech Stack:** TypeScript, viem, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-12-01-aliases-app-design.md`](../specs/2026-12-01-aliases-app-design.md)

## Global Constraints

- Bootstrap: `setupTxs` (packages/node/src/client.ts) and every path that installs ChainAccess + Aliases (local first install, cloud/new chain, root) also send `Aliases.register('aliases', <aliases>, 'builtin:aliases', '[<access>]', <access>)` from the bootstrap admin, in the same block. Same on every chain; no local/deployed or root-id branching.
- `KEPT` gains `aliases` (Uninstall refused, like `admins`).
- Workspace: `builtin:aliases` resolves to Aliases' ABI wherever built-in recipes do (e.g. `BUILTIN_ABIS`).
- App kind: `{ id: 'aliases', name: 'Aliases', type: 'Registry', single: true, alias: 'aliases', View: AliasesView }`; not offered in Available (can't be installed).
- Table columns: `Icon`, `Name`, `Alias`, `Kind`, `Address`, `Position`; rows in `byPosition` order; Name = `labelOf`; Icon = `iconOf`; Kind = the kind's name or `Other`; Position = the stored position or `—`.
- Drawer: title the label; fields `Label` (max 40), `Icon` (TYPES ids, plus "Kind's icon" = none); `Save`; `Move up` / `Move down` (within the table's order, disabled at the ends); `Open` (link to the contract's app via the URL nav); `Uninstall` (hidden for KEPT). Admin-only actions show plan 44's disabled-with-reason; on an Aliases without `metas()` the meta fields are hidden.
- Fresh local deploy needed. Tests one file at a time; no servers on 5173/5174/8080; never wrangler login/deploy. Commits `git commit --only -m "…" -- <paths>` (git add new files first), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md`.

## Review Focus

1. A new local chain, a new cloud chain and root all list `aliases` after bootstrap (Task 1).
2. Uninstall of `aliases` is refused; the deploy path (plan 47 adopts the dump's Aliases) still works (Task 1).
3. Editing a row's label and icon in the drawer updates the grid card and the table (Task 2).
4. Move up/down in the drawer follows the table order and is disabled at its ends; non-admins see the reason (Task 2).

---

### Task 1: Bootstrap lists Aliases in itself

**Files:** `packages/node/src/client.ts` (`setupTxs`), any other ChainAccess+Aliases installer (workspace `installLocal`/bare chain path, node root), `packages/workspace/src/workspace.ts` (`KEPT`, built-in ABI); tests in node and workspace (new chain, root, uninstall refused).
- [ ] Failing tests: Review Focus 1–2. Run → FAIL. Implement. Run node `root-identity`, `router-*` touched, workspace `meta`, `keyuse`, `install`, `samechain`, `workspace`, `deploy`-related tests → PASS; check the worker bundle (`bun build packages/node/src/worker.ts --target browser --external 'cloudflare:*'`). Commit `feat: Aliases lists itself`.

### Task 2: App: the Aliases app; docs

**Files:** `packages/app/src/apps/kinds.ts`, new `packages/app/src/aliases/AliasesView.tsx`, reuse `apps/MetaDialog.tsx` pieces, `keygroups/Table`, `shell/Drawer`; docs ADR-0047, architecture, READMEs (node, workspace, app).
- [ ] Failing tests: the kind (single, not in Available); table columns and order; drawer fields, Save, arrows disabled at ends, Uninstall hidden for KEPT, non-admin reasons; Review Focus 3–4 at the SSR level. Run → FAIL. Implement. Run `apps`, `appview`, `group`, `kinds`, new `aliases` test, `walkthrough`; `bun run build` → PASS. Commit `feat(app): the Aliases app — edit labels, icons and order` and `docs: Aliases as an app (ADR-0047)`.
