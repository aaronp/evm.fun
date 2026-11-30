# Plan 35: The chain policy — Implementation Plan

> **Status: to revise after plan 34.** Plan 34 (key groups across wallets) now owns key-group create/list and the
> keys-of-any-group UI (this draft's Tasks 5–6); the contracts table becomes a column on the existing ContractsPage;
> rules point at key sets. Revise before executing.

> **Update (plan 38):** `Policy` and `Guarded` were built in plan 38 (with Key Entries; see the design `../specs/2026-11-30-key-entries-bootstrap-design.md`, ADR-0035). The rest of this plan (Identity, rules on other contracts, the worker reading the policy) is plan 39 (t-194).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One `Policy` per chain answers `allows(caller, target, action)`; Onboarding, KeyGroup and ChainAccess's
admin functions ask it, the worker asks the same question, the workspace picks signers from it, and the app shows key
groups, rules and contracts as tables with ways to create each.

**Architecture:** `Guarded is SignedActions` gives every guarded contract one modifier over `policy.allows(_sender(),
address(this), msg.sig)`. Set-up deploys the Policy first (its deployer is a bootstrap until a rule governs the
policy), then `me` and Onboarding with it, then the default rules pointing at `me`. The worker's ACL gains `allows`,
judged on a transaction's recovered sender; the workspace's `eligible()` resolves `ruleOf` to a KeyGroup's members.

**Tech Stack:** Solidity ^0.8.28, Bun, TypeScript, viem 2.58, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-29-chain-policy-design.md`](../specs/2026-11-29-chain-policy-design.md)

## Global Constraints

- `IPolicy { allows(address caller, address target, bytes4 action) view returns (bool); ruleOf(address target, bytes4 action) view returns (IAllows); rules() view returns (Rule[]) }`, `struct Rule { address target; bytes4 action; IAllows allows; }`.
- `READ = bytes4(keccak256("mychain.read"))`, `WRITE = bytes4(keccak256("mychain.write"))`; the chain is `target = address(0)`. Exported from `@evmb/contracts` as `READ`/`WRITE` (Hex).
- Lookup for a selector: `(target, selector)` → `(target, WRITE)` → `(address(0), WRITE)` → none = no. `READ` only as `(address(0), READ)`. A reverting `IAllows` = no.
- Revert strings (exact): `not allowed` (Guarded), `would lock out`, `read is chain-level` (Policy). Event `RuleSet(address indexed target, bytes4 action, address allows)`.
- Constructors: `Policy(address bootstrap, bytes32 salt)`; `Onboarding(IPolicy policy, bytes32 salt)`; `KeyGroup(address key, string algorithm, string name, string signingUrl, IPolicy policy, bytes32 salt)`. Every caller passes 32 random bytes.
- ChainAccess: `address public policy` appended at **slot 9**; `setPolicy(address)`.
- Default rules at set-up: `(0, WRITE) → me`, `(0, READ) → me`, `(me, WRITE) → me`, `(policy, WRITE) → me` (last), then `ChainAccess.setPolicy(policy)`. Aliases names: `policy` (recipe `policy`), `me` (recipe `key-group`).
- Worker: writes judged on the **transaction's recovered sender**; reads on the request signer; no `policy()` (old ChainAccess, or zero) → today's behaviour.
- Copy (exact): `No key group on this chain may do this.` (eligible refusal, nothing sent) · `That change would leave you unable to change rules.` (app, for `would lock out`) · `No policy on this chain.` (tables on an old chain).
- Fresh local deploy required (`make clear-local`, `make dev-services`); local only; no servers on 5173/5174/8080 in tests.
- Tests one file at a time (`cd packages/<p> && bun test <file>`). Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, `.run/`, root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`, `welive.here/`.

## Review Focus

1. A rule pointing at an EOA or a reverting contract → `allows` is false, never a revert (Task 1); the workspace refuses with the exact copy and sends nothing (Task 4).
2. A change that would lock its author out (clearing the governing rule, or pointing it at a group the author isn't in) → reverts `would lock out` (Task 1); the app shows the copy, not a raw revert (Task 7).
3. A direct tx from a non-writer whose key a function rule allows → admitted, and the contract agrees; a tx whose sender differs from the request signer → judged on the sender (Task 3).
4. An old chain with no `policy()` → worker, workspace and app behave as today; the tables say `No policy on this chain.` (Tasks 3, 4, 7).
5. Identity set-up interrupted after the Policy install → a retry installs the rest and sets the rules, the bootstrap still open (Task 4).

## Decisions against the spec

- **New key group is two steps, not one submit:** `install` (deploy + Aliases) as the admin, then `setRule(group, WRITE → group)` through the grant path (it is a guarded, wallet-signed action). A group found without its self-rule gets it on retry. Cost: a group briefly governed by the chain default (`me`).

---

### Task 1: Policy, IPolicy, Guarded

**Files:**
- Create: `packages/contracts/src/IPolicy.sol`, `packages/contracts/src/Policy.sol`, `packages/contracts/src/Guarded.sol`
- Modify: `packages/contracts/build.ts` (if it lists sources), `packages/contracts/index.ts` (`Policy` artifact, `READ`, `WRITE`)
- Test: `packages/contracts/policy.test.ts`

**Interfaces:**
- Produces: `Policy` artifact; `READ`, `WRITE`; `Guarded(IPolicy p, bytes32 salt)` with `modifier allowed()` and `IPolicy public immutable policy`; `Policy.setRule(address target, bytes4 action, IAllows allows)`, `clearRule(address target, bytes4 action)`, `ruleOf`, `rules`, `allows`.

- [ ] **Step 1: Write the failing tests** in `policy.test.ts`, in-process like `onboarding.test.ts`:
  - `bootstrap sets rules until a governing rule exists`: bootstrap sets `(0, READ)`; still bootstrap; sets `(policy, WRITE) → G`; a further bootstrap `setRule` from a non-member reverts `not allowed`.
  - `lookup order`: with `(T, sel) → A`, `(T, WRITE) → B`, `(0, WRITE) → C`: a member of A only passes `sel`; a member of B passes another selector on T; a member of C passes on another target; nobody passes with no rules.
  - `read is chain-level`: `allows(x, 0, READ)` follows `(0, READ)`; `setRule(T≠0, READ, …)` reverts `read is chain-level`.
  - `reverting IAllows is no`: a rule pointing at an EOA and at a contract that reverts → `allows` false.
  - `no lock-out`: author in G clears `(policy, WRITE)` while no chain `WRITE` covers them → reverts `would lock out`; repointing it at a group without the author → `would lock out`; repointing at another group that includes the author → ok.
  - `act is judged as the signer`: a G member's signed `setRule` submitted by an outsider succeeds; an outsider's signature → `not allowed`.
  - `RuleSet` emitted; `rules()` lists current rules (cleared ones gone).
- [ ] **Step 2:** Run `cd packages/contracts && bun build.ts && bun test policy.test.ts` → FAIL (no Policy).
- [ ] **Step 3: Implement.** `Guarded` as in the spec. `Policy is IPolicy, Guarded` with `constructor(address bootstrap, bytes32 salt) Guarded(IPolicy(address(this)), salt)`; `setRule`/`clearRule` use `allowed` except while bootstrap (sender == bootstrap and no rule resolves for `(this, setRule.selector)`); after the change, require `allows(_sender(), address(this), this.setRule.selector)` else `would lock out` (skipped while still bootstrapping). `rules()` from an array + index mapping (swap-and-pop, like AllowList). `allows` calls `IAllows(a).allows(caller, 0, address(0))` in `try`/`catch` (false on revert or no code).
- [ ] **Step 4:** Run the test → PASS.
- [ ] **Step 5: Commit** `feat(contracts): Policy and Guarded — one allows(caller, target, action) per chain`.

### Task 2: Onboarding, KeyGroup and ChainAccess ask the policy

**Files:**
- Modify: `packages/contracts/src/Onboarding.sol`, `KeyGroup.sol`, `ChainAccess.sol`; artifacts via `bun build.ts`
- Modify tests: `packages/contracts/onboarding.test.ts`, `actions.test.ts`, `sessions.test.ts`, `chainaccess.test.ts`, `contracts.test.ts` (constructor args)

**Interfaces:**
- Consumes: Task 1's `Guarded`, `Policy`, `READ`/`WRITE`.
- Produces: the constructors in Global Constraints; `ChainAccess.policy()`, `setPolicy(address)`.

- [ ] **Step 1: Write the failing tests:**
  - onboarding: `issue` allowed for a member of the group `(onboarding, issue)` points at, refused (`not allowed`) for a `me` member when that rule names another group; `redeem` open as before; issuer recorded as `_sender()` via `act`.
  - KeyGroup: self-governed (`(g, WRITE) → g`): a member adds; admin-governed (`(g, WRITE) → admins`): an admin adds, a member can't; last-key guard unchanged; `allows`/`isMember` unchanged.
  - ChainAccess: before `setPolicy`, admin functions as today; after, `addWriter` allowed for the `(access, WRITE)`-resolved group and refused for the old admin key if not in it; `setPolicy` governed by the policy after it is set; `policy()` at slot 9 (read via `eth_getStorageAt` style as the existing slot tests do, if any).
- [ ] **Step 2:** `bun build.ts` and run each touched test file → FAIL.
- [ ] **Step 3: Implement.** Onboarding and KeyGroup extend `Guarded` (replacing their `SignedActions` base; `onlyIssuer`/`onlyMember` on `issue`/`revoke`/`add`/`remove` become `allowed`). ChainAccess: `onlyAdmin` = `policy != 0 ? IPolicy(policy).allows(msg.sender, address(this), msg.sig) : isAdmin(msg.sender)`; views unchanged; `setPolicy` is `onlyAdmin`.
- [ ] **Step 4:** Run each touched test file → PASS.
- [ ] **Step 5: Commit** `feat(contracts): Onboarding, KeyGroup and ChainAccess admin ask the chain policy`.

### Task 3: The worker: set-up, ACL and gate

**Files:**
- Modify: `packages/node/src/onboarding.ts` (root identity set-up), `packages/node/src/acl.ts`, `packages/node/src/service.ts`
- Test: `packages/node/test/root-identity.test.ts`, `acl.test.ts`, `service.test.ts`

**Interfaces:**
- Consumes: Task 2's constructors, `ChainAccess.policy()`.
- Produces: `ACL.allows(a: Address, target: Address, action: Hex): Promise<boolean | null>` (null = no policy); root set-up registers `policy` in Aliases.

- [ ] **Step 1: Write the failing tests:**
  - root-identity: after set-up, Aliases has `policy` and `me`; `ChainAccess.policy()` is it; the four default rules resolve to `me`; the root key can still issue codes.
  - acl: `allows` null on a ChainAccess fixture without `policy` (`ChainAccess.v3.json`); true/false from a policy otherwise.
  - service: a non-writer whose key `(T, sel)` allows is admitted for a direct tx to T; refused for another selector; a tx signed by key X sent in a request signed by key Y is judged on X; reads admitted by `(0, READ)` for a non-reader; a chain without policy behaves as before (existing tests stay green).
- [ ] **Step 2:** Run each file → FAIL.
- [ ] **Step 3: Implement.** Set-up (one submit, by nonce): `Policy(rootKey, salt)` first, then `me`, Profile, Session, Onboarding with the policy; register `policy`; `setRule` × 4 in the Global Constraints order; `setPolicy` before `setAdmin(me)`. ACL: `allows` reads `policy()` (`absent` → null). Service `#submit`: for a non-writer, before the session check, `allows(recoverTransactionAddress(tx), to, data.slice(0,10))` per (sender, target, selector), cached per request; `canRead(a)` = `allows(a, 0, READ) === true || acl.canRead(a)`.
- [ ] **Step 4:** Run each file → PASS.
- [ ] **Step 5: Commit** `feat(node): the worker sets up and asks the chain policy`.

### Task 4: Workspace: policy reads and writes, eligible from the policy, set-up

**Files:**
- Modify: `packages/workspace/src/workspace.ts`, `packages/workspace/src/onboarding.ts` (`isIssuerOn`)
- Test: `packages/workspace/test/policy.test.ts` (new), `identity.test.ts`, `actions.test.ts`, `codes.test.ts`

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces:
  ```ts
  type RuleView = { target: Address; targetName: string; action: Hex; actionName: string; allows: Address; groupName: string }
  policyOf(id: string): Promise<Address | null>
  rules(id: string): Promise<RuleView[] | null>            // null = no policy
  setRule(id: string, target: Address, action: Hex, allows: Address, signWith?: string): Promise<void>
  clearRule(id: string, target: Address, action: Hex, signWith?: string): Promise<void>
  eligible(id: string, contract: Address, selector: Hex): Promise<KeyView[]>   // was (id, contract, action name)
  signers(id: string, contract: Address, selector?: Hex): Promise<{ id: string; label: string }[]>
  ```
  `actionName`: the function name from the target's Aliases recipe ABI, `any write`, or `read`; `targetName`: the Aliases name or `(chain)`.

- [ ] **Step 1: Write the failing tests** (`policy.test.ts`, on the in-process harness):
  - `eligible follows the rule`: with `(onboarding, issue) → G2`, `eligible` returns G2's keys with their wallet ids; with a rule at an AllowList → `[]`, and `issueCode` refuses `No key group on this chain may do this.` with nothing sent.
  - `no policy → me`: an old chain's `eligible` is `me`'s keys (today's behaviour).
  - `setRule/clearRule` through a wallet grant; `rules()` names targets and actions.
  - `setupIdentity resumes`: interrupt after installing `policy`; a retry installs `me`… and sets the rules; `policyOf` is set.
  - `isIssuer` asks the policy for `(onboarding, issue)`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** `holder()` computes the selector before calling `eligible`. `eligible`: `ruleOf(contract, selector)` → a KeyGroup (has `keys()`) → its keys as `KeyView`; not one → `[]` and `holder` throws the copy; no policy → `me`. `setupIdentity`: install `policy` (`Policy(this.o.me, salt)`) first, `me` etc. with it, then the rules (direct calls while bootstrapping) and `setPolicy`, each skipped when present. `isIssuerOn` uses `allows(me, onboarding, issue selector)` when a policy exists.
- [ ] **Step 4:** Run `policy.test.ts`, `identity.test.ts`, `actions.test.ts`, `codes.test.ts`, `onboarding.test.ts` one at a time → PASS.
- [ ] **Step 5: Commit** `feat(workspace): signers and the Onboarding gate follow the chain policy`.

### Task 5: Workspace: key groups

**Files:**
- Modify: `packages/workspace/src/workspace.ts`
- Test: `packages/workspace/test/keygroups.test.ts` (new), `identity.test.ts`

**Interfaces:**
- Consumes: Task 4.
- Produces:
  ```ts
  type KeyGroupView = { name: string; address: Address; keys: KeyView[]; governedBy: Address | null }  // governedBy = ruleOf(group, WRITE)
  keyGroups(id: string): Promise<KeyGroupView[]>        // Aliases entries with recipe kind key-group, me first
  createKeyGroup(id: string, name: string, first: { raw: string; name: string; wallet: string }, signWith?: string): Promise<KeyGroupView>
  addKey(id, raw, name, keyWallet, signWith?, group?: Address)    // group defaults to me
  removeKey(id, key, signWith?, group?: Address)
  ```
- [ ] **Step 1: Write the failing tests:** `createKeyGroup` installs it, registers it, and sets `(group, WRITE) → group` (governedBy = itself); a retry after the install sets only the rule; `keyGroups` lists `me` first then others; `addKey(..., group)` on a self-governed group is eligible for its members only (a `me`-only key is refused with the copy); the role call (writer/deployer) is only added for `me`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** (install as `install()` does; the rule via `setRule`).
- [ ] **Step 4:** Run `keygroups.test.ts`, `identity.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(workspace): key groups — create, list, keys of any group`.

### Task 6: App: key groups table, New key group, keys of a group

**Files:**
- Create: `packages/app/src/policy/Table.tsx` (the shared table), `packages/app/src/policy/KeyGroupsCard.tsx`, `packages/app/src/policy/NewKeyGroupModal.tsx`, `packages/app/src/policy/view.ts`
- Modify: `packages/app/src/chains/ChainDetail.tsx`, `packages/app/src/App.tsx`, `packages/app/src/identity/IdentityCard.tsx` (keys of a given group)
- Test: `packages/app/test/policy.test.ts` (new; view functions only, no DOM)

**Interfaces:**
- Consumes: Task 5.
- Produces: `Table<T>({ columns: { title: string; cell(r: T): ReactNode }[]; rows: T[]; empty: string; action?: { label: string; onClick(): void } })`; view helpers `groupRows(gs: KeyGroupView[])` → `{ name, address, keys, governedBy }` display strings.
- [ ] **Step 1: Write the failing tests:** `groupRows` shows `me` first, the key count, and "governed by" as the group's name (itself, another group's name, or the short address).
- [ ] **Step 2:** Run `cd packages/app && bun test test/policy.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Key groups card in the chain's detail (columns: Name, Address, Keys, Governed by; **New key group**). New key group: name, then a wallet and one of its keys (reuse Add key's wallet-then-key picker), Sign with. A row opens the group's keys: `IdentityCard`'s Chain keys list parameterised by group (`addKey`/`removeKey` with `group`).
- [ ] **Step 4:** Run the test; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): key groups table and New key group`.

### Task 7: App: policy and contracts tables, New rule

**Files:**
- Create: `packages/app/src/policy/PolicyCard.tsx`, `packages/app/src/policy/NewRuleModal.tsx`, `packages/app/src/policy/ContractsTable.tsx`
- Modify: `packages/app/src/policy/view.ts`, `packages/app/src/chains/ChainDetail.tsx`, `packages/app/src/App.tsx`, `packages/app/src/onboarding/OnboardingPage.tsx` (gate already via `isIssuer`)
- Test: `packages/app/test/policy.test.ts`

**Interfaces:**
- Consumes: Tasks 4–6.
- Produces: view helpers `ruleRows(rules: RuleView[], groups: KeyGroupView[])`, `writeSummary(contract: Address, rules: RuleView[], groups)` (e.g. `issue: issuers · other: me`), `ruleError(e: unknown): string` (maps `would lock out` to the copy).
- [ ] **Step 1: Write the failing tests:** `ruleRows` names `(chain)`, `any write`, `read`, function names and groups; `writeSummary` lists function rules then `other: <chain or contract WRITE group>`; `ruleError` maps `would lock out` to `That change would leave you unable to change rules.` and passes other messages through plan 32's `text()` mapping; `rules === null` → `No policy on this chain.`
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** Policy card (Contract, Action, Group; ChainAccess's old roles as a final row labelled `roles (old)`; **New rule**; per row change and clear). New rule: contract (Aliases, or *the chain*), action (functions from its ABI, *any write*; *read* only for the chain), group (Key groups), Sign with (`ws.signers(id, policy, setRule selector)`). Contracts table (Name, Address, Kind, Who may write; **New contract** → the existing Studio deploy).
- [ ] **Step 4:** Run the test; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): policy and contracts tables, New rule`.

### Task 8: Docs, risks, board

**Files:** `docs/adr/decisions.md` (ADR-0032: the chain policy — Policy/Guarded, selector actions, READ/WRITE, bootstrap, sender-judged worker, approach C), `docs/risks/risks.md` (R100: two admission paths during C; rating proposed, left for Aaron), `docs/board/board.md` (t-174 in Doing with the spec's browser check unticked; new Backlog cards: "Audit access controls for inconsistencies", "Session grants as an IAllows", "Any-of / all-of groups"), `docs/architecture.md` (roadmap 1: the policy built; `eligible()` from the policy), `docs/identity.md` (questions 1, 3: answered by the policy for these contracts), `packages/app/README.md` (the three tables; `read` gates what the worker serves, not who can read storage). Confirm ids are free.

- [ ] **Step 1:** Write them in each file's existing format.
- [ ] **Step 2: Commit** `docs: plan 35 the chain policy (ADR-0032, R100, backlog)`.
