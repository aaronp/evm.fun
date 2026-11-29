# Plan 34: Key groups across wallets — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Key groups that mix keys from different wallets: list, create, edit and unlist them, see the registered
wallets and what they hold, and a checked walkthrough showing it end to end.

**Architecture:** No contract changes. Key groups are Aliases entries whose recipe id is `key-group`; the workspace's
`me`-only key methods take a group, and a group's `add`/`remove` are signed by its own members (a KeyGroup governs
itself). The app reuses plan 33's Chain keys card for any group, adds a Wallets view and a Key groups table, and a
second walkthrough on plan 33's engine.

**Tech Stack:** Bun, TypeScript, viem 2.58, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-29-key-groups-across-wallets-design.md`](../specs/2026-11-29-key-groups-across-wallets-design.md)
(entities: [`docs/architecture.md`](../../architecture.md#entities-the-source-of-truth))

## Global Constraints

- No Solidity changes; reuse KeyGroup, Aliases (`register` via `install()`, `remove(name)`), `createWallets().list()`, `ChainKeysCard`, plan 33's walkthrough engine.
- A key group = an Aliases entry with `parseRecipe(recipe)?.id === 'key-group'` (builtin). `me` first in every list; `me` can't be unlisted (`me can't be removed`).
- Who signs a group's `add`/`remove`: that group's members, narrowed to the chosen wallet (plan 33's copy: `No wallet "<id>" is set up in this app.` · `No key on this chain is held by <label>.`). Any other contract: `me`'s members, as today.
- Writer/deployer role calls only for `me`'s keys.
- Wallet ids stay opaque: no branching on an id in app or workspace logic (walkthrough checks excepted, as plan 33 ruled).
- Walkthrough id `key-groups-across-wallets`, title "Key groups across wallets", four steps in the spec's order.
- Local only; no servers on 5173/5174/8080 in tests. Tests one file at a time (`cd packages/<p> && bun test <file>`). Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, `.run/`, root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`, `welive.here/`.

## Review Focus

1. A key in `me` but not in group G tries to change G → refused with the no-key copy, nothing sent (Task 1).
2. Removing a group's last key → the contract's `last key` revert surfaces as readable copy, not a raw revert (Task 2).
3. A group name already taken, or invalid for Aliases → `name taken` / `bad name` before anything is deployed (Task 1).
4. A wallet that holds no keys (fresh Simple wallet, Copy and paste) when creating a group → the form offers paste and creates nothing until a key is given (Task 2).
5. The walkthrough's step 4 passing before the removal → checks read the group fresh; the removed key's address is the one kept from step 1 (Task 3).

---

### Task 1: Workspace: key groups

**Files:**
- Modify: `packages/workspace/src/workspace.ts`
- Test: `packages/workspace/test/keygroups.test.ts` (new), `identity.test.ts` (existing callers stay green)

**Interfaces:**
- Produces:
  ```ts
  type KeyGroupView = { name: string; address: Address; keys: KeyView[] }
  keyGroups(id: string): Promise<KeyGroupView[]>                                   // me first, then Aliases order
  createKeyGroup(id: string, name: string, first: { raw: string; name: string; wallet: string }): Promise<KeyGroupView>
  removeKeyGroup(id: string, name: string): Promise<void>                          // Aliases.remove; 'me' refused
  addKey(id, raw, name, keyWallet, signWith?, group?: Address): Promise<void>      // group defaults to me
  removeKey(id, key, signWith?, group?: Address): Promise<void>
  eligible(id: string, contract: Address, action: string): Promise<KeyView[]>      // a key group's own members for that group
  signers(id: string, contract: Address): Promise<{ id: string; label: string }[]> // unchanged signature; follows eligible
  ```
- [ ] **Step 1: Write the failing tests** (`keygroups.test.ts`, on `harness.ts`):
  - `lists key groups, me first`: after `createKeyGroup('team', …)`, `keyGroups` is `[me, team]`; `team.keys[0].walletId` is the given wallet.
  - `create refuses a taken or bad name before deploying`: `name taken`, `bad name`; nothing installed.
  - `a group is changed by its own members`: a key only in `me` asked to add to `team` → `No key on this chain is held by <label>.`, nothing sent; a `team` member's wallet signs it; the added key records its wallet id.
  - `roles only for me`: adding to `team` sends no ChainAccess call; adding to `me` still does (existing test).
  - `remove a group`: `removeKeyGroup('team')` unlists it; `removeKeyGroup('me')` → `me can't be removed`.
- [ ] **Step 2:** `cd packages/workspace && bun test test/keygroups.test.ts` → FAIL.
- [ ] **Step 3: Implement.** `keyGroups`: `contracts(id)` filtered by recipe id, each group's `keys()` read as `lookup` reads `me`'s (factor that read out rather than copying it). `createKeyGroup`: `install()` KeyGroup with `[key, 'secp256k1', first.name, first.wallet, salt]` and recipe `key-group`. `eligible`: if `contract` is a listed key group, its keys; else `me`'s. `addKey`/`removeKey` target `group ?? me`, role call only when the target is `me`. `removeKeyGroup`: `Aliases.remove(name)` as the admin, like `install`.
- [ ] **Step 4:** Run `keygroups.test.ts`, then `identity.test.ts`, `actions.test.ts` one at a time → PASS.
- [ ] **Step 5: Commit** `feat(workspace): key groups — list, create, unlist, keys of any group`.

### Task 2: App: Wallets view, Key groups table, a group's keys

**Files:**
- Create: `packages/app/src/keygroups/Table.tsx` (shared table), `packages/app/src/keygroups/KeyGroupsCard.tsx`, `packages/app/src/keygroups/NewKeyGroupModal.tsx`, `packages/app/src/keygroups/WalletsCard.tsx`, `packages/app/src/keygroups/view.ts`
- Modify: `packages/app/src/identity/IdentityCard.tsx` (`ChainKeysCard` takes a group and shows a Wallet column), `packages/app/src/chains/ChainDetail.tsx`, `packages/app/src/App.tsx`
- Test: `packages/app/test/keygroups.test.ts` (new; view functions only, no DOM)

**Interfaces:**
- Consumes: Task 1.
- Produces: `Table<T>({ columns: { title: string; cell(r: T): ReactNode }[]; rows: T[]; empty: string; action?: { label: string; onClick(): void } })`;
  `walletMix(keys: KeyView[], walletOf: (k: KeyView) => string, labels: { id: string; label: string }[]): string` (e.g. `This browser ×1 · Simple wallet ×2`; an unregistered id shown by its id);
  `walletRows(list: { id: string; label: string }[], groups: KeyGroupView[], walletOf): { id; label; onChain: number }[]`;
  `keyGroupError(e: unknown): string` (maps `last key` to `A key group needs at least one key.`, else plan 32's `text()`).
- [ ] **Step 1: Write the failing tests:** `walletMix` counts by wallet in registration order, unregistered ids last by id; `walletRows` counts this chain's keys per wallet across all groups; `keyGroupError` maps `last key`.
- [ ] **Step 2:** `cd packages/app && bun test test/keygroups.test.ts` → FAIL.
- [ ] **Step 3: Implement.** In the chain's detail: **Wallets** (Wallet, Id, Keys on this chain, and "Show keys" calling `wallet.keys()` with the popup primed in the click), **Key groups** (Name, Address, Keys, Wallets; **New key group**; a row opens that group in `ChainKeysCard`, with Add key from any wallet, Remove, and Remove group except for `me`). New key group: name, then the wallet-then-key picker Add key uses (paste allowed).
- [ ] **Step 4:** Run the test; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): wallets view and key groups table — keys across wallets`.

### Task 3: Walkthrough "Key groups across wallets"

**Files:**
- Create: `packages/app/src/walkthrough/keyGroupsAcrossWallets.ts`
- Modify: `packages/app/src/App.tsx` (add it to the Ribbon's `walkthroughs`)
- Test: `packages/app/test/walkthrough.test.ts`

**Interfaces:**
- Consumes: plan 33's `Walkthrough`/`Step`/`Check` types and `reading()`; Task 1's `keyGroups`.
- [ ] **Step 1: Write the failing tests:** each step fails before and passes after its change, on fakes like plan 33's:
  1. *Create a key group with a This browser key*: a non-`me` group exists with a key whose `walletOf` is `this-browser`; its address and that key go in `state`.
  2. *Add a Simple wallet key*: that group has a key whose `walletOf` is `simple-wallet`.
  3. *Add a key by copy and paste*: that group has a key whose `walletOf` is `manual`.
  4. *Remove the This browser key, signed through the Simple wallet*: the key from step 1 is gone from that group.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** with `go` targets onto the chain's Key groups card.
- [ ] **Step 4:** Run the test; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): walkthrough — Key groups across wallets`.

### Task 4: Docs and board

**Files:** `docs/adr/decisions.md` (ADR-0032: key groups as Aliases entries of kind `key-group`, signed by their own members until the policy; the entity diagram as the source of truth), `docs/board/board.md` (a card for this plan in Doing with the walkthrough browser check unticked; t-174 stays in Next, now "after plan 34"; Backlog: "Audit access controls for inconsistencies" with the overlaps from `architecture.md`'s entities section), `packages/app/README.md` (Wallets view, Key groups, the walkthrough). Confirm ids are free.

- [ ] **Step 1:** Write them in each file's existing format.
- [ ] **Step 2: Commit** `docs: plan 34 key groups across wallets (ADR-0032, backlog)`.
