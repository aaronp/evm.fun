# Plan 38: Key entries and the chain bootstrap — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every chain gets an `admins` key group, a `policy` and a `keys` Key Entries contract at creation; key
metadata lives in Key Entries (not KeyGroup), managed from a Key entries table, and local chains can act.

**Architecture:** New Solidity `IPolicy`/`Policy`/`Guarded` (plan 35's design) and `KeyEntries`; `KeyGroup` keeps
only addresses. The workspace joins Key Entries into its `KeyView`s, bootstraps chains (`setupChain`), applies local
chains' calls to their dump, and picks signers from the policy. The app adds a Key entries table and a Set up button.

**Tech Stack:** Solidity 0.8.38 (solc via `packages/contracts/build.ts`), Bun, TypeScript, viem 2.58, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-key-entries-bootstrap-design.md`](../specs/2026-11-30-key-entries-bootstrap-design.md)
(policy details: [`2026-11-29-chain-policy-design.md`](../specs/2026-11-29-chain-policy-design.md), "The interface and the contract" and "`Guarded`")

## Global Constraints

- Aliases names and recipe ids: `admins` (`key-group`), `policy` (`policy`), `keys` (`key-entries`). `me` and its code stay as they are.
- `KeyGroup`: `struct Key { address key; uint64 addedAt; }`, `constructor(address key, bytes32 salt)`, `add(address key)`, `remove(address key)` (`onlyMember`, last-key guard), `keys()`, `members()`, `isMember`, `allows` unchanged in meaning.
- `KeyEntries is Guarded`: `struct Entry { address key; bytes publicKey; string algorithm; string name; string walletId; uint64 addedAt; }`; `register(address key, bytes publicKey, string algorithm, string name, string walletId)`, `update(address key, string name, string walletId)`, `remove(address key)` — all `allowed`; views `entry(address)`, `entries()`, `has(address)`. Reverts: `bad public key`, `key exists`, `no such key`. Events `KeyRegistered(address indexed key, string name)`, `KeyUpdated(address indexed key)`, `KeyRemoved(address indexed key)`.
- `Policy`: plan 35's spec verbatim — `IPolicy { allows(caller, target, bytes4 action); ruleOf(target, action) returns (IAllows); rules() }`, `Rule { address target; bytes4 action; IAllows allows; }`, `READ = bytes4(keccak256("mychain.read"))`, `WRITE = bytes4(keccak256("mychain.write"))`, chain = `address(0)`, lookup selector → `(target, WRITE)` → `(address(0), WRITE)` → none = no; reverting `IAllows` = no; `setRule`/`clearRule` guarded, no lock-out (`would lock you out`); `constructor(address bootstrap, bytes32 salt)`, bootstrap may `setRule` until a rule governs the policy. Policy asks a key set `IAllows(r).allows(caller, bytes16(action), target)`.
- `Guarded is SignedActions`: `constructor(IPolicy p, bytes32 salt)`, `modifier allowed()` → `require(policy.allows(_sender(), address(this), msg.sig), "not allowed")`.
- Bootstrap order: `admins` KeyGroup(me) → `policy`(bootstrap me) → `keys`(policy) → `setRule(address(0), WRITE, admins)` → `register(me, publicKey or 0x, 'secp256k1', 'This browser', 'this-browser')`.
- Copy: `unregistered` (a key's name with no entry); `This chain predates key entries; create a new one.`; `Only admins can change key entries.` (for `not allowed` on `keys`); `Set up this chain`.
- `KeyView` keeps `{ key, algorithm, name, signingUrl, walletId, addedAt }` and gains `registered: boolean`; for an unregistered key: `name: 'unregistered'`, `algorithm: ''`, `walletId: ''`, `signingUrl: ''`, `addedAt` from the group.
- Fresh local deploy for cloud chains (`make clear-local`, `make dev-services`); no migration.
- Local only; no servers on 5173/5174/8080 in tests. Tests one file at a time (`cd packages/<p> && bun test <file>`). Rebuild artifacts with `cd packages/contracts && bun run build`. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, `.run/`, root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`, `welive.here/`, `Makefile`, `bun.lock`.

## Review Focus

1. A key that is a member of `admins` but has no entry tries to register itself → allowed (membership, not entry, decides) (Tasks 1, 4).
2. `setupChain` on a chain interrupted after `policy` but before the rule → resumes, sets the rule, registers; never deploys a second `policy` (Task 3).
3. Removing a key's entry while it's in a group → the group still lists it as `unregistered`; nothing reverts (Tasks 1, 3).
4. A cloud chain without the bundle (root after `make clear-local`) → key groups read without errors (keys `unregistered`) and the Contracts page offers Set up this chain to admins only (Tasks 3, 5).
5. Registering a public key whose address differs from `key` → `bad public key`, shown as copy (Tasks 1, 5).

---

### Task 1: Contracts: Policy, Guarded, KeyEntries; KeyGroup holds addresses

**Files:** Create `packages/contracts/src/IPolicy.sol`, `Policy.sol`, `Guarded.sol`, `KeyEntries.sol`, tests `packages/contracts/policy.test.ts`, `keyentries.test.ts`; Modify `src/KeyGroup.sol`, `index.ts` (export `Policy`, `KeyEntries`), `build.ts` if it lists sources, `artifacts/*` (rebuilt); tests that construct KeyGroup: `sessions.test.ts`, `onboarding.test.ts`, `chainaccess.test.ts`, `actions.test.ts`; `packages/signer/test/scope.test.ts` if it deploys KeyGroup.

**Interfaces — Produces:** the Solidity API in Global Constraints; `@evmb/contracts` exports `Policy`, `KeyEntries`, `KeyGroup` (new ABI).
- [ ] **Step 1: Write the failing tests** (`policy.test.ts`, in the style of `sessions.test.ts`):
  - `bootstrap sets the first rule, then loses the power` — bootstrap `setRule(0, WRITE, g)` ok; a second call from bootstrap not in `g` → `not allowed`.
  - `lookup order` — `(t, sel)` beats `(t, WRITE)` beats `(0, WRITE)`; nothing → `allows` false.
  - `a reverting key set is a no`.
  - `no lock-out` — a member of `g` setting `(0, WRITE)` to a group they're not in → `would lock you out`.
  - `rules() lists set rules; clearRule removes`.
  (`keyentries.test.ts`):
  - `admins register, update, remove` — with rule `(0, WRITE) → admins`; `entry(k)` fields; `entries()` order; `has`.
  - `others are refused` — non-member → `not allowed`, also via a signed `act` from a non-member.
  - `a member with no entry may register itself` (Review Focus 1).
  - `public key must match` — 65-byte key for another address → `bad public key`; empty `0x` accepted.
  - `key exists` / `no such key`.
  KeyGroup in existing tests: `constructor(key, salt)`; `add(key)`; `keys()` returns `{ key, addedAt }`.
- [ ] **Step 2:** `cd packages/contracts && bun run build && bun test policy.test.ts` (then `keyentries.test.ts`) → FAIL.
- [ ] **Step 3: Implement.** No-lock-out check: after the change, `allows(msg sender, address(this), setRule.selector)` must still hold.
- [ ] **Step 4:** Rebuild; run `policy.test.ts`, `keyentries.test.ts`, `sessions.test.ts`, `onboarding.test.ts`, `chainaccess.test.ts`, `actions.test.ts`, `contracts.test.ts` one at a time → PASS.
- [ ] **Step 5: Commit** `feat(contracts): Policy, Guarded and KeyEntries; KeyGroup holds addresses`.

### Task 2: Node: root's set-up with the new KeyGroup

**Files:** Modify `packages/node/src/onboarding.ts` (`me` KeyGroup args `[rootKey, salt]`), `packages/node/scripts/e2e.ts`; tests `packages/node/test/root-identity.test.ts`, `router-actions.test.ts`, `router-sessions.test.ts`, `router-onboarding.test.ts` where they construct or read KeyGroup.
**Interfaces — Consumes:** Task 1's KeyGroup.
- [ ] **Step 1:** Update the tests' KeyGroup construction and `keys()` expectations (no name/algorithm); run each → FAIL against the old onboarding.ts.
- [ ] **Step 2: Implement** the constructor change; root's key metadata is no longer set here (Set up this chain registers it).
- [ ] **Step 3:** Run those four test files and `acl.test.ts`, `service.test.ts` one at a time → PASS.
- [ ] **Step 4: Commit** `fix(node): root's me KeyGroup holds addresses`.

### Task 3: Workspace: entries joined into key views, setupChain, local calls

**Files:** Modify `packages/workspace/src/workspace.ts`; Create `packages/workspace/test/keyentries.test.ts`; update `test/keygroups.test.ts`, `identity.test.ts`, `onboarding.test.ts`, `actions.test.ts`, `harness.ts` for the new KeyGroup.

**Interfaces:**
- Consumes: Task 1.
- Produces:
  ```ts
  export const PREDATES = 'This chain predates key entries; create a new one.'
  chainSetup(id: string): Promise<'ready' | 'missing' | 'old'>   // ready: admins+policy+keys+rule; old: a key group with the pre-38 ABI
  setupChain(id: string): Promise<void>                          // resumable bootstrap (Global Constraints order), admin only
  createChain(name, desc): Promise<ChainRecord>                  // now bootstraps in the same block before saving; throws, saving nothing, on cancel/revert
  ```
  `keysOf` joins `keys` entries (when listed) into `KeyView` (`registered`); a group read on an `'old'` chain throws `PREDATES`. `calls`/`act` on a **local** chain apply the calls to the dump signed by `me` in one block (as `installLocal`), then save; `signWith` is ignored there.
- [ ] **Step 1: Write the failing tests** (`keyentries.test.ts`, on `harness.ts`):
  - `a new local chain has admins, policy and keys, my key registered` — `contracts(id)` names include all three; `chainSetup` → `ready`; `keyGroups` `admins` keys `[{ key: me, name: 'This browser', walletId: 'this-browser', registered: true }]`.
  - `create is all or nothing` — keys whose `resolve` throws `cancelled` → `createChain` rejects and `chains()` is unchanged.
  - `setupChain resumes` (Review Focus 2) — a cloud chain with `admins` and `policy` installed but no rule → `setupChain` installs `keys`, sets the rule, registers; one `policy` alias.
  - `unregistered keys read without errors` (Review Focus 3, 4) — a group with a key lacking an entry → `name: 'unregistered'`, `registered: false`; a cloud chain without the bundle → `chainSetup` `missing`, groups still read.
  - `an old chain says so` — a stored dump with the pre-38 KeyGroup (fixture bytecode/ABI from git `HEAD~` artifacts, saved under `test/fixtures/`) → `chainSetup` `old`, `keyGroups` rejects with `PREDATES`.
  - `local chains can act` — `addKey` on a local chain's `admins` group changes the dump.
- [ ] **Step 2:** `cd packages/workspace && bun test test/keyentries.test.ts` → FAIL.
- [ ] **Step 3: Implement.** The public key for my entry comes from the signer (`toPublicKey` of the unlocked account) when available, else `0x`.
- [ ] **Step 4:** Run `keyentries.test.ts`, `keygroups.test.ts`, `identity.test.ts`, `install.test.ts`, `workspace.test.ts`, `actions.test.ts`, `onboarding.test.ts` one at a time → PASS.
- [ ] **Step 5: Commit** `feat(workspace): bootstrap every chain; key views read Key Entries; local chains act`.

### Task 4: Workspace: the key entries API, signers from the policy

**Files:** Modify `packages/workspace/src/workspace.ts`; Test `packages/workspace/test/keyentries.test.ts`, `keygroups.test.ts`.

**Interfaces:**
- Consumes: Task 3.
- Produces:
  ```ts
  export type KeyEntryView = { key: Address; publicKey: Hex | ''; algorithm: string; name: string; walletId: string; addedAt: number; groups: string[] }
  keyEntries(id: string): Promise<KeyEntryView[]>                                   // groups: names of listed key groups containing it
  registerKey(id: string, raw: string, name: string, walletId: string, signWith?: string): Promise<void>  // raw: address or 0x04 public key
  updateKeyEntry(id: string, key: Address, name: string, walletId: string, signWith?: string): Promise<void>
  removeKeyEntry(id: string, key: Address, signWith?: string): Promise<void>
  ```
  `eligible(id, contract, action)`: when the chain has `policy`, the members of the key group `ruleOf(contract, action-selector-or-WRITE)` resolves to (if it is a listed key group); else today's behaviour. `createKeyGroup` and `addKey` register the key in the same submit, before the group call, when it has no entry and the signer is eligible for `keys`; otherwise they add without registering.
- [ ] **Step 1: Write the failing tests:** register by address and by public key (`publicKey` stored); `bad public key` surfaces before sending; update and remove; `keyEntries` lists `groups`; `eligible(keys)` = `admins` members (a key only in `me` not offered); `addKey` of an unregistered key → entry exists after; a key in `admins` with an entry → `addKey` sends no register.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `keyentries.test.ts`, `keygroups.test.ts`, `identity.test.ts` one at a time → PASS.
- [ ] **Step 5: Commit** `feat(workspace): key entries — register, update, remove; signers follow the policy`.

### Task 5: App: Key entries table, Set up this chain, unregistered keys

**Files:** Create `packages/app/src/keyentries/KeyEntriesCard.tsx`, `packages/app/src/keyentries/RegisterKeyModal.tsx`, `packages/app/src/keyentries/view.ts`; Modify `packages/app/src/contracts/ContractsPage.tsx` (the card and Set up this chain above the contract list), `packages/app/src/chains/NewChainModal.tsx` or wherever New chain submits (show the thrown reason), `keygroups/*` and `wallets/view.ts` (show `unregistered` muted; `PREDATES` as a notice); Test `packages/app/test/keyentries.test.ts`.

**Interfaces:**
- Consumes: Tasks 3–4 (`chainSetup`, `setupChain`, `keyEntries`, `registerKey`, `updateKeyEntry`, `removeKeyEntry`, `KeyView.registered`, `PREDATES`).
- Produces: `entryRows(entries: KeyEntryView[], walletLabel: (id: string) => string): { key; name; algorithm; wallet; added; groups }[]` (`wallet`: the registered label, else the id, else `—`; `groups`: joined, else `—`); `keyEntryError(e: unknown): string` (`not allowed` → `Only admins can change key entries.`, `bad public key` → `That public key isn't for this address.`, `key exists` → `That key is already registered.`, else plan 32's `text()`).
- [ ] **Step 1: Write the failing tests:** `entryRows` labels and `—`s; `keyEntryError` mappings; `keyRows` (Wallets) shows `unregistered` for `registered: false`.
- [ ] **Step 2:** `cd packages/app && bun test test/keyentries.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Table in plan 34's `Table` style: Key, Name, Algorithm, Wallet, Added, In key groups; **Register key** (wallet-then-key picker as Add key uses, or paste; name; wallet), row **Edit** (name, wallet), **Remove**. **Set up this chain** shown when `chainSetup` is `missing` and the user can install; `old` → the `PREDATES` notice instead of the tables.
- [ ] **Step 4:** Run `keyentries.test.ts`, `keygroups.test.ts`, `wallets.test.ts`, `walkthrough.test.ts`, `identity.test.tsx` one at a time; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): Key entries table; set up a chain; unregistered keys`.

### Task 6: Docs

**Files:** `docs/architecture.md` (entities: KEY_ENTRIES, POLICY, KEY_GROUP without metadata; IDENTITY and PROFILE marked plan 39 / 40; `admins` vs `me`), `docs/adr/decisions.md` (ADR-0035: key metadata in Key Entries; bootstrap by deploy order; `admins` governs, `me` becomes Profile's identity in plan 40), `docs/board/board.md` (t-193 Doing for plan 38 with the browser check: create a local chain → Contracts shows admins, policy, keys and the Key entries table with your key; register a Simple wallet key; edit; remove; Set up this chain on root after `make clear-local`; t-194 Next "Plan 39: Identity and policy rules"; t-195 Next "Plan 40: Contacts from the chain"; t-174 points to t-194), `docs/superpowers/plans/2026-11-29-plan35-chain-policy.md` header note (Policy/Guarded built in plan 38; the rest is plan 39), `packages/app/README.md`, `packages/contracts/README.md`. Confirm ids are free.
- [ ] **Step 1:** Write them in each file's existing format.
- [ ] **Step 2: Commit** `docs: plan 38 key entries and the chain bootstrap (ADR-0035)`.
