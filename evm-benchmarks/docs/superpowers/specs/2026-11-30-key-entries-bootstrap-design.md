# Key entries and the chain bootstrap — design

Date: 2026-11-30 · Status: draft for approval · **Plan 38**, first of three (then plan 39: Identity and policy
rules; plan 40: Contacts from the chain) · Entities: [`docs/architecture.md`](../../architecture.md#entities-the-source-of-truth)
· Builds on the approved policy design [`2026-11-29-chain-policy-design.md`](2026-11-29-chain-policy-design.md) (plan 35)

## Intent

Aaron: the app's data should be served from the **selected chain**. Today "You" in Contacts is this browser's keys,
and a new local chain starts with no contracts. The next step after having keys is **registering them and their
metadata on chain**: a **Key Entries** contract that records each key's name, wallet id and algorithm, managed from a
table (register, list, update, remove). Who may write it is decided by a **contract policy** pointing at a key group,
so admins can register keys made on other devices. A new chain is bootstrapped from a single admin key. The entity
diagram is the source of truth, and the Contracts UI shows its entities as tables.

## The model (agreed)

```
KEY_ENTRIES  one per chain: address → { publicKey?, algorithm, name, walletId, addedAt }   guarded by POLICY
KEY_GROUP    member addresses only (no metadata); the app joins Key Entries for names
IDENTITY     a KeyGroup or other Identities; answers allows(caller)                          (plan 39)
POLICY       rule: (contract, action) → key set / Identity; action = selector, or READ / WRITE
PROFILE      an identity's public face: metadata + named groups; points at an Identity       (plan 40)
CONTRACT     listed in Aliases; guarded by POLICY (Key Entries now; others in plan 39)
CHAIN        lists CONTRACTs; created with the bootstrap bundle
WALLET       holds KEYs; a key's walletId is recorded in Key Entries
```

- **Bootstrap without a special case or upgradeable contracts (agreed):** a key group's members are plain addresses
  and need no entry, so the circle breaks by deploy order: `admins` KeyGroup (my key) → `policy` (bootstrap: me) →
  `keys` Key Entries (guarded by the policy) → rule `chain WRITE → admins` (ends the policy's bootstrap) → my key's
  entry. A key with no entry shows as **unregistered**.
- **Profile points at an Identity** (Claude's call, Aaron OK'd the model): "who may act" stays separate from "who
  this is".
- **`admins` and `me` are different things (Aaron, option A):** `admins` is the chain's governing key group (the
  Policy's default and Key Entries' writers). `me` stops being an Aliases name and becomes the **identity property on
  the Profile** (Profile already stores `me`; plan 40 renames it to the identity it points at and drops the `me`
  alias). Plan 38 adds `admins` and leaves today's `me`-alias code (identity lookup, Add key defaults, roles) alone;
  where a chain also has `me` (cloud identity set-up), both start with the same key.

## Goals (plan 38)

1. **`KeyEntries` contract**, `Guarded` by the policy:
   `register(key, publicKey, algorithm, name, walletId)`, `update(key, name, walletId)`, `remove(key)`;
   views `entry(key)`, `entries()`, `has(key)`. A non-empty `publicKey` must be a 65-byte `0x04…` secp256k1 key whose
   address is `key` (`bad public key`). `register` of a held key → `key exists`; `update`/`remove` of an absent one →
   `no such key`. Events `KeyRegistered`, `KeyUpdated`, `KeyRemoved`.
2. **`Policy` and `Guarded`** exactly as plan 35's design specifies (interface, `READ`/`WRITE` constants, lookup
   order, reverting `IAllows` = no, no lock-out, bootstrap constructor) — built here because Key Entries needs them.
   Only `KeyEntries` and `Policy` itself are guarded in this plan.
3. **`KeyGroup` loses metadata:** `Key { address key; uint64 addedAt }`, `constructor(address key, bytes32 salt)`,
   `add(key)`; still self-governing (`onlyMember`) until plan 39. `isMember`, `members`, `allows`, last-key guard
   unchanged.
4. **The bootstrap bundle** (`setupChain(id)` in the workspace, resumable like `setupIdentity`: each step skipped when
   its alias or rule is there): Aliases names `admins` (recipe `key-group`), `policy` (recipe `policy`), `keys`
   (recipe `key-entries`); then `setRule(address(0), WRITE, admins)`; then my key's entry (`This browser`, its
   algorithm, wallet id `this-browser`, public key when known).
   - **New chains** run it at creation (`createChain`), local ones included, so a new chain is never empty.
   - **Existing chains** (root, older local chains) show **Set up this chain** on the Contracts page (admin only).
5. **Local chains can act.** Today `act`/`calls` submit only to cloud chains. Plan 38 applies a local chain's calls
   to its stored dump, signed by `me`, the way `installLocal` applies installs (one block, then the dump saved).
   **Sign with** another wallet on a local chain is out of scope (the local chain's admin signs).
6. **The app reads metadata from Key Entries:** names, algorithms and wallet ids in Key groups, Chain keys, the
   Wallets page (`keyRows`) and walkthrough checks come from `keys` entries; `walletOf(k)` reads the entry's wallet
   id. A key with no entry: name `unregistered`, wallet unknown (shown as `—`; signing falls back to the default
   wallet, as an empty wallet id does today).
7. **Key entries table** on the chain's Contracts page, in plan 34's `Table` style: Key, Name, Algorithm, Wallet,
   Added, In key groups; **Register key** (a key from a registered wallet's `keys()`, or paste an address or `0x04`
   public key; name; wallet), **Edit** (name, wallet), **Remove**. Refusals as copy (`not allowed` → `Only admins
   can change key entries.`).
8. **Adding a key to a group registers it when it has no entry** (Claude's call): the Add key form keeps its name and
   wallet fields; the register goes in the same submit, before the add, when the signer may write `keys`.
9. **Docs:** the entity diagram gains KEY_ENTRIES and POLICY (IDENTITY and PROFILE marked plan 39/40); an ADR; board
   cards for this plan (browser check) and plans 39, 40 in Next.

## Claude's calls (from the builder check)

- **Who signs follows the policy where it has a rule:** `eligible(id, contract, action)` asks the chain's `policy`
  (`ruleOf(contract, WRITE)` resolved to its key set's members) when the chain has one; otherwise today's behaviour.
  So "Sign with" offers exactly the keys Key Entries accepts.
- **Chains saved before plan 38** (no `keys` alias and the old KeyGroup ABI) are not migrated: the app shows
  `This chain predates key entries; create a new one.` where it would read key groups. **Set up this chain** is for
  cloud chains set up before the bundle existed (root after `make clear-local`), not for old-ABI chains.
- **Creating a chain is all or nothing:** the bootstrap is applied to the new dump in one block before the record is
  saved; a cancelled unlock or a reverted step means no chain is created, with the reason shown in the New chain form.
  (With plan 37's first-run key, creating usually needs no prompt.)

## Non-goals (plan 38)

- Identity, rules on other contracts (Onboarding, KeyGroup, ChainAccess), the worker reading the policy, and the
  Identities / Policy rules tables → **plan 39**.
- Contacts' "You" from the chain's Profile → **plan 40**.
- Keys in other algorithms signing (t-190); key-entry history.
- Migrating chains deployed with the old KeyGroup: fresh local deploy (`make clear-local`, `make dev-services`), as
  plan 35 already requires.

## Anti-goals

- **Two copies of a key's metadata** (the reason for Key Entries).
- **A special bootstrap kind of group, or upgradeable proxies** (Aaron: neither needed; deploy order suffices).
- **Branching on wallet ids** (plan 33's rule).
- **A chain that starts empty**.

## Constraints

- Contracts in `packages/contracts/src` (Solidity ^0.8.20, the repo's existing build); `SignedActions._sender()` for
  every guarded check.
- Plan 34's key-group workspace API keeps its shape where it can (`keyGroups`, `createKeyGroup`, `addKey`,
  `removeKey`); `createKeyGroup`'s first key's name and wallet go to Key Entries.
- Local only; no servers on 5173/5174/8080 in tests; tests one file at a time.

## Approaches (Aaron chose B)

- **A. One plan for Key Entries, Identity, policy rules, bootstrap, tables and Contacts.** Nothing usable until all
  of it lands.
- **B. Three plans, each working on its own (chosen):** 38 Key Entries + bootstrap; 39 Identity + policy rules (the
  rest of plan 35, plus Onboarding's admin check on root); 40 Contacts from the chain.
- **C. Contacts first on today's per-group metadata.** Builds on what plan 38 removes.

## Left to the builder

The table's look (plan 34's `Table`), copy beyond what's fixed above, file layout, how `setupChain` batches its
steps per submit.
