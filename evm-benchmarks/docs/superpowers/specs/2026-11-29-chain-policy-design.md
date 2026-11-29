# The chain policy: one question, asked by contracts and the worker — design

Date: 2026-11-29 · Status: approved; **plan 35**, after plan 34 (key groups across wallets,
[`2026-11-29-key-groups-across-wallets-design.md`](2026-11-29-key-groups-across-wallets-design.md)) · Card: t-174 ·
Entities: [`docs/architecture.md`](../../architecture.md#entities-the-source-of-truth)
Background: [`docs/architecture.md`](../../architecture.md) (roadmap 1, "Next: the chain policy"),
[`docs/identity.md`](../../identity.md) (open questions 1, 3, 4), plan 33
([`2026-11-29-wallets-registry-walkthrough-design.md`](2026-11-29-wallets-registry-walkthrough-design.md)).

## Intent

Aaron's model: a KeyGroup is just keys plus metadata (`me` is a convention). A **policy** says which key set
(a KeyGroup, or anything answering `IAllows`) may do which action on which contract. Contracts and the worker ask it the same question, so access is
simple, reusable, consistent and easy to reason about: "may this signer do this action on this contract?" It
replaces hard-coded issuers and admin checks, and gives key rotation and moderation (a group governed by itself or by
an admin group) without new mechanisms.

## Goals

- **`IPolicy.allows(caller, target, action)`**, answered by a `Policy` contract; a contract is given the policy it asks (set-up gives a chain's contracts one).
- **A rule is `(target, action) → IAllows`**: a KeyGroup, an AllowList, or anything answering `allows`.
- **An action is both** (Aaron): a function selector (`msg.sig`) on a contract, or the chain-level `READ` / `WRITE`.
- **A `Guarded` base** that any contract extends: its constructor takes the policy; a guarded function uses one
  modifier that asks `policy.allows(_sender(), address(this), msg.sig)`.
- **The worker asks the same question** before admitting a transaction, and for reads.
- **Scope now (Aaron: approach C):** `Policy`, `Guarded`, Onboarding `issue`/`revoke`, KeyGroup `add`/`remove`,
  ChainAccess's admin functions, the worker gate, and the app showing and changing rules.
- **Key groups are plan 34's** (create, list, keys across wallets). This plan adds: "Sign with" offers the keys of
  whichever key set the policy names for the action.
- **Clear tabular views (Aaron):** policy rules as a table with a way to create one, in the style of plan 34's key
  groups table; contracts stay on the existing ContractsPage, which gains a "who may write" column.
- A backlog card: **audit access controls for inconsistencies** (Aaron).

## Non-goals

- Moving Session grants and ChainAccess reader/writer/deployer lists into the policy (backlog; they stay as a
  fallback the worker also accepts).
- The host reading the policy for chain creation and code redemption, and sponsorship across chains (t-180).
- Rules pointing at a group on another chain (t-180 or later). Same-chain only.
- Thresholds (k of n) (t-181).

## Anti-goals

- **Two answers to one question.** The worker's check must be the contract's check asked early, never a separate
  rule that could disagree.
- **Hand-typed action names.** Actions are selectors; names come from the ABI, for display only.
- **A policy change that locks its author out.**
- **Calling `read` privacy.** `READ` gates what the worker serves; anyone with a node or a state copy can read
  storage. The docs say so.

## Constraints

- Builds on plan 31's `SignedActions` (`_sender()`), plan 32/33's wallets and grants, `IAllows`.
- Fresh local deploy (`make clear-local`, `make dev-services`): constructors change.
- Local only; no servers on 5173/5174/8080 in tests.

## Approaches (Aaron chose C)

- **A. Contracts and the worker both ask, for every guarded contract now.** The full model; touches every contract
  and Session grants at once.
- **B. Only the worker asks.** Smallest; a contract-to-contract call bypasses it, and the policy is advice to the
  worker's operator.
- **C. A's model, for the contracts this needs now (chosen).** Onboarding, KeyGroup, ChainAccess admin; the worker
  gate reads the policy and falls back to today's roles and sessions. The rest moves later, tracked by the audit card.

## Design

### The interface and the contract

```solidity
interface IPolicy {
    function allows(address caller, address target, bytes4 action) external view returns (bool);
    function ruleOf(address target, bytes4 action) external view returns (IAllows); // resolved, zero = none
    function rules() external view returns (Rule[] memory);                          // for the app and views
}
struct Rule { address target; bytes4 action; IAllows allows; }
```

- **`Policy is IPolicy, Guarded`** guards itself: `setRule(target, action, allows)` and `clearRule(target, action)`
  are guarded functions, so changing a rule is itself an action with its own rule. Emits `RuleSet(target, action,
  allows)`.
- **Reserved actions:** `READ = bytes4(keccak256("mychain.read"))`, `WRITE = bytes4(keccak256("mychain.write"))`
  (**Claude's call**: derived constants, so they don't sit on a common real selector). The chain itself is
  `target = address(0)`.
- **Lookup, the same everywhere:** for a function selector: the rule for `(target, selector)`; else
  `(target, WRITE)`; else `(address(0), WRITE)`; else none, and none means **no**. `READ` is chain-level only:
  `(address(0), READ)` (**Claude's call**: storage is visible chain-wide through state, blocks and subscribe, so a
  per-contract read rule would promise what the worker can't keep).
- **A reverting `IAllows` is a no** (`try`/`catch`), as the worker's ACL already treats a reverting Session
  (**Claude's call**).
- **A rule may point at its target**, e.g. `(KeyGroup X, WRITE) → X`: the group governs itself. Pointing it at an
  admin group instead gives moderation.
- **No lock-out:** `setRule`/`clearRule` refuse a change after which the caller could no longer call `setRule`
  ("can't saw off the branch you sit on"), like AllowList's last-entity guard.
- **Bootstrap (Claude's call):** `constructor(address bootstrap, bytes32 salt)`. While no rule governs the policy
  itself (no `(policy, setRule)`, `(policy, WRITE)` or chain `WRITE` rule resolves), `bootstrap` may call
  `setRule`; the first such rule ends it for good. Set-up can then deploy the policy first and the rest after, in
  one submit or in resumable steps (`setupIdentity` installs one contract per tx), and the lock-out guard applies
  from the first governing rule on.

### `Guarded`

```solidity
abstract contract Guarded is SignedActions {
    IPolicy public immutable policy;
    constructor(IPolicy p, bytes32 salt) SignedActions(salt) { policy = p; }
    modifier allowed() { require(policy.allows(_sender(), address(this), msg.sig), "not allowed"); _; }
}
```

- Always `_sender()`, so a wallet-signed `act` and a direct call are judged the same.
- Contracts take the policy, never a bare group, so rules change without redeploying.
- `Policy` itself is `Guarded` with `policy = this` (**Claude's call**: constructor sets it to `address(this)`),
  plus the bootstrap rule above.

### Contracts in scope

- **Onboarding**: constructor `(IPolicy policy, bytes32 salt)`; `issue` and `revoke` are `allowed`; `redeem`
  unchanged (anyone with a code). The stored issuer is still `_sender()`.
- **KeyGroup**: constructor gains the policy; `add` and `remove` are `allowed` (today `onlyMember`). Its `allows` and
  `isMember` are unchanged: it is still the group a rule points at. Last-key guard unchanged.
- **ChainAccess**: gains `policy` and `setPolicy(p)`. Once set, its `onlyAdmin` functions (`setPolicy` included,
  so the policy can be replaced or cleared) ask the policy, otherwise today's `isAdmin`. Its views (`isAdmin`,
  `canRead`/`canWrite`/`canDeploy`, `admins`) stay `admin`-based (**Claude's call**: set-up makes `me` both the
  admin and the policy's default, so they agree by default; the divergence after a rule change is on the audit card). It stays `msg.sender`-based (it isn't a
  `SignedActions`); that inconsistency goes on the audit card (**Claude's call**: ChainAccess sits at a fixed
  genesis address; making it a SignedActions is a larger change).

### Chain set-up and defaults

- Set-up (root's one-time identity set-up in `node/src/onboarding.ts`, and the same for a new chain's identity)
  deploys the `Policy`, then `me` and Onboarding with it, then sets the default rules in the same submit:
  - `(address(0), WRITE) → me`, `(address(0), READ) → me`: the chain's default is `me`, as today.
  - `(me, WRITE) → me`: `me` governs itself, as today.
  - `(policy, WRITE) → me`: `me` changes rules.
  - ChainAccess `setPolicy(policy)`.
- Addresses come from the deployer's nonces in that one submit, as set-up already does (**left to the builder**).
- Whoever creates another KeyGroup also sets its self-rule in the same submit; one without a rule falls back to the
  chain default (`me` governs it).

### The worker

- The ACL (`node/src/acl.ts`) gains `allows(a, target, action)`, reading `ChainAccess.policy()`; no policy → today's
  behaviour.
- **Writes:** a transaction to `to` with selector `s` (first 4 bytes of its data) is admitted when
  `allows(from, to, s)`, where `from` is the **transaction's sender** (recovered from the signed tx), the account
  the contract will judge, not the key that signed the HTTP request (**Claude's call**: otherwise the worker and the
  contract can disagree, the anti-goal), **or** by today's paths: a writer, a session grant, or a signed action (`act` is admitted
  and the contract asks the policy about the signer inside it). Contract creation stays ChainAccess's deploy role.
- **Reads:** allowed when `allows(signer, address(0), READ)` or `canRead` (the request signer: reads have no tx).
- One policy call per (target, selector) per request, as the session check caches today.

### Key groups

- **Created** by a "New key group" form: name, first key (picked from a wallet as Add key does, recording its wallet
  id). One submit deploys the KeyGroup with the chain's policy, registers it in Aliases with the `key-group` recipe,
  and sets its self-rule `(group, WRITE) → group`. Admin-governed instead: the rule form points it at another group.
- **Listed** from the chain's Aliases entries with the `key-group` recipe (`me` included); that list is "the chain's
  key groups" everywhere in the app.
- **Who signs (replacing `eligible()` = `me`):** the workspace resolves `policy.ruleOf(target, selector)`; when the
  rule's IAllows is a KeyGroup, the eligible keys are its members (with their wallet ids, as plan 33). Not a
  KeyGroup (an AllowList, an EOA, none) → no eligible keys, refused with `No key group on this chain may do this.`
  and nothing sent. "Sign with" then lists the wallets holding those keys, as plan 33 does.

### The app: tables

One table style used for all three (follow the app's existing list and card styles; **left to the builder**: the
exact look), each in the chain's detail with a **New …** button:

```
Key groups                                      [New key group]
 Name     Address      Keys  Governed by
 me       0x12…ab      3     me
 issuers  0x34…cd      1     issuers

Policy                                              [New rule]
 Contract     Action          Group      Set by (block)
 (chain)      any write       me         #1
 (chain)      read            me         #1
 Onboarding   issue           issuers    #42
 Policy       any write       me         #1
 ChainAccess  roles (old)     admin: me  —
```

- **Key groups**: a row opens the group's keys (the existing Chain keys card, generalised from `me` to any group:
  add and remove keys, signed through "Sign with" under that group's rule).
- **Policy**: rules resolved from `rules()`, names from the ABI and Aliases; ChainAccess's old roles listed as such.
  **New rule**: contract (from Aliases), action (a function from its ABI, *any write*, or the chain's *read*), group
  (from Key groups); signed through "Sign with" (`setRule` via `act`). A row offers change and clear. The lock-out
  refusal shows as copy, not a raw revert.
- **Contracts**: the existing ContractsPage (no new table) gains a "who may write" summary from the policy, e.g.
  `issue: issuers · other: me`; contracts are deployed through the existing Studio, and new guarded ones take the
  policy as their first constructor argument.
- The Onboarding page's "can issue" asks the policy for `(onboarding, issue)` instead of `me` membership.
- The plan-33 walkthrough keeps working: the default rules point at `me`.

## Backlog (new cards)

1. **Audit access controls for inconsistencies** (Aaron): ChainAccess `msg.sender` vs `_sender()`; IAllows'
   unused `subject`/`owner`; reader/writer/deployer lists and Session grants vs the policy; the worker's several
   admit paths becoming one question.
2. Session grants as an `IAllows` (a rule pointing at "`me` or a live session key").
3. Any-of / all-of groups as `IAllows` (several groups on one rule).

## Risks

- **Two admission paths during C.** The worker accepts the policy or the old roles, so removing someone from the
  policy doesn't remove a writer role. The Policy table lists the old roles too; the audit card closes it.
- **A mistaken rule locks out an action** (not the policy itself). Recoverable by whoever holds the policy rule.
- **Reserved action constants collide with a real selector.** Negligible; documented.

## Verifying

- Contracts: lookup order (function → contract → chain → none); a self-governed KeyGroup; an admin-governed one;
  Onboarding `issue` refused for a non-member, allowed after a rule points at their group; `setRule` refusing its
  author's lock-out; `act` judged as the signer; ChainAccess admin via the policy.
- Worker: a tx admitted by a function rule for a non-writer; refused when no rule and no role; read gate; the old
  paths still work.
- Workspace: eligible keys follow the policy's rule (a non-`me` group's keys; a non-KeyGroup rule refused, nothing
  sent); a new key group is deployed, registered and self-governed in one submit.
- App: the three tables list what the chain has; New key group, New rule (change, clear) through a wallet; the lock-out
  copy; the Onboarding page's gate.
- **Browser check:** on a fresh deploy, point `(onboarding, issue)` at a second KeyGroup holding a Simple wallet
  key, and issue a code with it while `me` can't.

## Left to the builder

The tables' look and copy (one shared style), set-up addresses, file layout, event names beyond `RuleSet`.
