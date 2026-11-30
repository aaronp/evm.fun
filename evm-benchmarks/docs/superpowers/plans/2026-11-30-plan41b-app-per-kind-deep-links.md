# Plan 41b: One app per kind; deep links — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Contracts grid shows one app per kind (multi-instance kinds open on a table of their instances), and
navigation lives in the URL so any view can be deep-linked and Back/Forward work.

**Architecture:** A pure grouping step turns the installed Aliases list into apps (singles, collections, Other
contracts); a `CollectionView` lists a collection's instances and opens one in the existing `AppView`. A small `nav`
module parses and formats the URL query; App keeps its nav state in sync with `history` (push on navigation, restore
on `popstate` and at load).

**Tech Stack:** React, TypeScript, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-contract-apps-design.md`](../specs/2026-11-30-contract-apps-design.md) — "Addendum: one app per kind; deep links (plan 41b)"

## Global Constraints

- Card names: a multi-instance kind's plural — `Key groups`, `Tokens`, `APIs`; a market kind `<name>s` unless its name ends in `s`. Counts: `N groups`, `N tokens`, `N APIs` (singular when 1: `1 group`, `1 token`, `1 API`); market `N contracts`. Unknown recipes: one app `Other contracts`, count `N contracts`.
- Collection table columns: Name, Address, then the kind's summary; action `New <kind name>` (e.g. `New key group`) opening the Install dialog for that kind. Rows open the instance's AppView. Breadcrumb `Contracts / <collection> / <alias>`; a single stays `Contracts / <alias>`.
- The gear menu appears on instance views only.
- URL parameters: `s` ∈ `contracts | chains | wallets | contacts`; `on` = chain id; `app` = kind id for a collection (e.g. `key-group`, a market kind's recipe id), the alias for a single, `other` for Other contracts; `item` = instance alias; `panel` ∈ `permissions | read | events | abi | explorer | apis`. Wallets: `app` = wallet id; contacts: `app` = contact/group ref as `contact:<id>` / `group:<id>`.
- `chain`, `code`, `approve`, `auto` keep their meaning and are left untouched in the URL.
- Navigation clicks `history.pushState`; restoring from the URL (load, `popstate`) uses `replaceState` only to drop parts that no longer exist (fallback to the nearest existing level: item → app → chain → section).
- Local only; tests one file at a time; no servers on 5173/5174/8080. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `docs/board/board.md` (controller adds board cards) or other unrelated files.

## Review Focus

1. A chain with two key groups, a token and an unknown contract → grid shows `Key groups 2 groups`, `Tokens 1 token`, `Other contracts 1 contract`, plus the singles (Task 1).
2. Uninstalling the last instance of a collection → back to the grid, the collection card gone (Task 1).
3. Opening `?s=contracts&on=<id>&app=key-group&item=admins&panel=events` in a fresh tab → that panel, once data loads; `item=nope` → the Key groups table (Task 2).
4. Back after opening an instance → the collection table; Back again → the grid (Task 2).
5. A link with `?code=…` or `?chain=…` still opens its dialog, and navigating doesn't strip those params until the dialog is done (Task 2).

---

### Task 1: One app per kind; the collection view

**Files:** Create `packages/app/src/apps/group.ts` (pure), `packages/app/src/apps/CollectionView.tsx`; Modify `packages/app/src/apps/AppsPage.tsx`, `packages/app/src/apps/AppView.tsx` (breadcrumb with an optional collection level), `packages/app/src/apps/kinds.ts` (plural + count noun per multi kind), `packages/app/src/App.tsx` (pane: `{ id; kind: 'detail'; app: string; item?: string }`); Test `packages/app/test/group.test.ts`, `apps.test.tsx`, `appview.test.tsx`.
**Interfaces — Produces:**
```ts
export type AppEntry =
  | { app: string; kind: Kind; single: ContractView }                    // app = alias
  | { app: string; kind?: Kind; collection: ContractView[]; title: string; count: string }  // app = kind id or 'other'
groupApps(installed: ContractView[], market?: Market): AppEntry[]       // singles and collections, in first-installed order
```
`CollectionView({ ws, chain, entry, market, canInstall, onOpen(alias), onNew() })`.
- [ ] **Step 1: Failing tests:** `groupApps` for Review Focus 1's chain (titles, counts, singular `1 token`, order); a market kind's plural; `apps.test.tsx`: the grid renders one card per entry, a multi kind is still under Available after one is installed; `CollectionView` renders the table with `New key group` and each alias; AppView breadcrumb `Contracts / Key groups / admins` with the collection link.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** Uninstall from an instance returns to its collection, or to the grid when it was the last one (Review Focus 2).
- [ ] **Step 4:** Run `group.test.ts`, `apps.test.tsx`, `appview.test.tsx`, `kinds.test.ts`, `keygroups.test.ts`, `walkthrough.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): one app per kind; collections list their instances`.

### Task 2: Navigation in the URL

**Files:** Create `packages/app/src/nav.ts` (pure); Modify `packages/app/src/App.tsx` (section, selected chain, pane, wallet and contact selection read from / written to the URL); Test `packages/app/test/nav.test.ts`; Docs: `packages/app/README.md`, `docs/adr/decisions.md` (ADR-0039: one app per kind; navigation in the URL query).
**Interfaces — Produces:**
```ts
export type Nav = { s?: Section; on?: string; app?: string; item?: string; panel?: Panel }
parseNav(search: string): Nav                    // ignores unknown values; keeps nothing else
formatNav(n: Nav, search: string): string        // sets s/on/app/item/panel, preserves other params (chain, code, approve, auto)
```
- [ ] **Step 1: Failing tests:** round-trip `parseNav(formatNav(n, ''))`; `formatNav` keeps `code=x&chain=y&auto=1`; unknown `s`/`panel` ignored; empty fields omitted; `formatNav` output order stable (`s, on, app, item, panel` then the rest).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** App derives its nav state from one `Nav` value: navigation calls push it (`history.pushState`), `popstate` and first load parse it; once the chain list / contracts load, a missing level is dropped with `replaceState` (Review Focus 3). Opening the `?code` / `?chain` dialogs is unchanged (Review Focus 5).
- [ ] **Step 4:** Run `nav.test.ts`, `apps.test.tsx`, `appview.test.tsx`, `chains.test.tsx`, `onboarding.test.tsx`, `walkthrough.test.ts`, `shell.test.tsx`, `contacts.test.tsx`, `wallets.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): navigation in the URL — deep links and Back` and `docs: one app per kind; deep links (ADR-0039)`.
