# Plan 41: One list of contract kinds; one Contracts screen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Contracts is one apps screen (installed on top, available as wireframes below a divider, a toggle at the upper
right); every installable built-in is offered through one Install path; opening an app shows its own view with a gear
menu for the shared developer panels.

**Architecture:** A single kinds list in the app (`apps/kinds.ts`) replaces the Deploy catalogue's `builtins` and the
type guess in `contracts/view.ts`; kinds match installed Aliases entries by recipe. The Contracts screen and the app
view are generic and read everything kind-specific from the kind. The workspace gains `uninstall`; the node records
root's Onboarding recipe.

**Tech Stack:** React, TypeScript, viem, Bun, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-contract-apps-design.md`](../specs/2026-11-30-contract-apps-design.md) (section "Plan 41"); mockup [`2026-11-30-contract-apps-mockup.html`](../specs/2026-11-30-contract-apps-mockup.html)

## Global Constraints

- Kind ids = recipe ids: `key-group`, `policy`, `key-entries`, `profile`, `sessions`, `token`, `onboarding`, `http-api`. Singles and their fixed aliases: `policy`→`policy`, `key-entries`→`keys`, `profile`→`profile`, `sessions`→`sessions`.
- Install wiring: Policy and Key entries → `ws.setupChain(id)`; Profile and Sessions → `ws.setupIdentity(id)`; Key group → `ws.createKeyGroup(id, name, first)`; others → `ws.install(id, …)`. Onboarding refused off root: `Onboarding can only be installed on Root.`
- Not offered: Aliases, ChainAccess, AllowList, AssetToken, Swap, Pool, OrderBook, Settlement, HashLock, AtomicSwap; installed anyway → the Custom look, opens on Read & write.
- Toggle labels `All` · `Installed` · `Available` (with counts on the last two), default `All`, remembered in localStorage key `contracts-view` (try/catch). Divider label `Available`. Wireframe action `+ Install`. Last Available card `Create your own`. Marketplace link `Marketplace…`.
- Gear menu items, in order: `Permissions`, `Read & write`, `Events`, `ABI`, `Block explorer`, `APIs`, `Open in Studio`, separator, `Uninstall`. (`Rename, icon & position` arrives in plan 42.)
- Uninstall copy: `The contract stays on the chain; only its entry goes.`; refused for `me`, `admins`, `policy`, `keys`, `profile`, `sessions` with `<name> can't be removed`.
- Back link `Contracts / <label>`; label = alias name in this plan.
- No branching on alias names in the Contracts page or app view (kinds match by recipe).
- Local only; no servers on 5173/5174/8080 in tests; tests one file at a time. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, root `package.json`, `Makefile`, `bun.lock`, `docs/*/card.json`, `_site/`, `welive.here/`; `docs/board/board.md` has the user's edits — the controller commits board cards.

## Review Focus

1. A single kind already installed (e.g. `keys`) → not under Available; a multi kind (Key group, Token) still is (Task 2).
2. Installing Policy on a chain that already has `admins` but no `policy` → runs `setupChain`, which resumes, never a second `admins` (Tasks 2, 3).
3. An Aliases entry with an unknown or empty recipe (root's old Onboarding, a benchmark contract) → shown with the Custom look, opens on Read & write, no crash (Tasks 2, 4).
4. Uninstall of a kept name → refused before any prompt; of anything else → only the Aliases entry goes, the grid updates (Tasks 1, 4).
5. Signed out (plan 38c) → the grid shows the sign-in notice; Available still lists kinds (they need no read) (Task 3).

---

### Task 1: Node and workspace: Onboarding's recipe; uninstall

**Files:** Modify `packages/node/src/onboarding.ts` (register `onboarding` with `formatRecipe({ kind: 'builtin', id: 'onboarding', sha256 })` of Onboarding's bytecode and its params, as `register()` does for `me`), `packages/workspace/src/workspace.ts`; Test `packages/node/test/router-onboarding.test.ts` or `root-identity.test.ts`, `packages/workspace/test/install.test.ts`.
**Interfaces — Produces:** `Workspace.uninstall(id: string, name: string): Promise<void>` — refuses kept names (Global Constraints) before unlocking; `no such contract` when absent; local and cloud chains; `removeKeyGroup` becomes `uninstall` plus its key-group check.
- [ ] **Step 1: Failing tests:** root's `onboarding` alias has recipe id `onboarding`; `uninstall` removes a token's entry (local and cloud), refuses `keys` with `keys can't be removed` and no `ask`, rejects an unknown name with `no such contract`.
- [ ] **Step 2:** Run each → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `router-onboarding.test.ts`, `root-identity.test.ts`, `service.test.ts` (node); `install.test.ts`, `keygroups.test.ts`, `signin.test.ts` (workspace) → PASS.
- [ ] **Step 5: Commit** `feat: root's Onboarding has its recipe; uninstall a contract`.

### Task 2: App: the kinds list

**Files:** Create `packages/app/src/apps/kinds.ts`; Modify `packages/app/src/studio/catalogue.ts` (its `builtins` and `builtinContract` come from kinds), `packages/app/src/contracts/view.ts` (`contractCard` type from `kindOf`); Test `packages/app/test/kinds.test.ts`.
**Interfaces — Produces:**
```ts
export type Kind = {
  id: string; name: string; type: ContractType; desc: string; source: 'builtin' | 'market'
  contract?: Contract; entry?: MarketEntry; alias?: string            // alias: singles only
  single?: boolean
  can?(chain: ChainRecord): string | undefined                        // refusal copy
  params?(ctx: KindCtx): Param[]                                      // Install form fields with defaults
  install?(ws: Workspace, chain: ChainRecord, input: InstallInput): Promise<void>
  summary?(ws: Workspace, chain: ChainRecord, c: ContractView): Promise<string>
  View?: (p: AppViewProps) => ReactNode
}
kinds(market?: { url: string; entries: MarketEntry[] }): Kind[]        // built-ins first, then market
kindOf(c: ContractView, market?: …): Kind | undefined                  // by parsed recipe (builtin id, or market index+id)
available(chain: ChainRecord, installed: ContractView[], market?: …): Kind[]   // can() passes; singles not installed
```
`Param`, `KindCtx`, `InstallInput`, `AppViewProps` are the implementer's to define in `kinds.ts`; `AppViewProps` = `{ ws; chain; c: ContractView; open(alias: string): void }`. Key entries' `View` = the existing `KeyEntriesCard` content (moved, not rewritten). `summary`: Key entries `N keys`, Key group `N members`, Policy `N rules`, HTTP API `N routes`; others none.
- [ ] **Step 1: Failing tests:** every Global Constraints kind id present once; `kindOf` maps `builtin:key-group;sha256=…` → Key group, an empty recipe → undefined, a market recipe → its entry; `available` hides an installed single and keeps Key group and Token; `available` on a non-root chain omits Onboarding (and its `can` gives the copy); not-offered contracts never appear.
- [ ] **Step 2:** `cd packages/app && bun test test/kinds.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `kinds.test.ts`, `catalogue.test.ts`, `contracts.test.tsx`, `deploy.test.tsx` → PASS.
- [ ] **Step 5: Commit** `feat(app): one list of contract kinds`.

### Task 3: App: the Contracts screen and one Install dialog

**Files:** Create `packages/app/src/apps/AppsPage.tsx`, `packages/app/src/apps/InstallDialog.tsx`; Modify `packages/app/src/App.tsx` (Contracts section: no middle column; the Deploy pane replaced; `keyEntries` prop gone), `packages/app/src/contracts/ContractsPage.tsx` / `ContractList` (removed or reduced to what AppsPage reuses), `packages/app/src/studio/DeployPage.tsx` (its Create-your-own and marketplace parts reused; the built-in grid gone); Test `packages/app/test/apps.test.tsx`.
**Interfaces:** Consumes Task 2. Produces `AppsPage({ chain, installed?, error?, market, canInstall, onOpen(alias), onInstall(kind), onCreate(), onMarket() })`, `InstallDialog({ kind, chain, taken: string[], onClose })` (name defaulting by `defaultName`, the kind's params, Sign with; runs `kind.install` or `ws.install`).
- [ ] **Step 1: Failing tests** (render to string, as `contracts.test.tsx` does): installed cards show kind name and summary; an unknown recipe card has the Custom look; the divider `Available` precedes wireframe cards with `+ Install`; `Create your own` is the last Available card; the toggle shows `Installed 3` / `Available N`; with `Installed` selected no Available section renders; the toggle helper reads `contracts-view` with a throwing localStorage → `All`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** per the mockup; Install disabled with the existing no-permission copy when `canInstall` is false.
- [ ] **Step 4:** Run `apps.test.tsx`, `contracts.test.tsx`, `deploy.test.tsx`, `editor.test.tsx`, `keyentries.test.ts`, `shell.test.tsx`, `signin.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): one Contracts screen — installed and available`.

### Task 4: App: the app view and its gear menu; docs

**Files:** Create `packages/app/src/apps/AppView.tsx`, `packages/app/src/apps/GearMenu.tsx`, `packages/app/src/apps/ActivityPanel.tsx`, `packages/app/src/apps/PermissionsPanel.tsx`; Modify `packages/app/src/contracts/ContractDetail.tsx` (its sections exported as panels: Read & write, Events, ABI, APIs), `App.tsx` (pane `detail` renders `AppView`); Docs: `packages/app/README.md`, `docs/architecture.md` (Contracts as apps), `docs/adr/decisions.md` (ADR-0038: contract kinds list; Aliases is the inventory; apps screen). Test `packages/app/test/appview.test.tsx`.
**Interfaces:** Consumes Tasks 1–3. Produces `AppView({ ws, chain, c, kind?, onBack, onOpen(alias) })`.
- [ ] **Step 1: Failing tests:** header shows `Contracts / <name>` and a gear button with `aria-haspopup="menu"`; the menu lists the Global Constraints items in order; a kind with a `View` renders it as the body, one without renders Read & write; Activity rows show event name, short tx hash, block; Permissions shows the alias `access` and, for a policy-guarded contract, the governing group's name; `Open in Studio` is disabled when the source can't be resolved; Uninstall of `keys` isn't offered (kept names hide it).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** Menu in ProfileMenu's style; closes on choose / Escape / outside click. Uninstall asks for confirmation with the Global Constraints copy, then `ws.uninstall`, then back to the grid. Open in Studio forks into a draft with `from` = the recipe (reuse the editor's fork path).
- [ ] **Step 4:** Run `appview.test.tsx`, `apps.test.tsx`, `contract-page.test.tsx`, `apis.test.tsx`, `keyentries.test.ts`, `identity.test.tsx`, `walkthrough.test.ts`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): apps open on their own view; a gear for the rest` and `docs: contracts as apps (ADR-0038)`.
