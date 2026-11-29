# Key groups across wallets — design (short)

Date: 2026-11-29 · Status: approved (Aaron) · Plan 34, before the chain policy (plan 35,
[`2026-11-29-chain-policy-design.md`](2026-11-29-chain-policy-design.md)) · Entities:
[`docs/architecture.md`](../../architecture.md#entities-the-source-of-truth)

## Intent

Aaron: "having our key group public keys able to track our wallet ids is primary". Show that several kinds of wallet
are registered, that transactions are signed with keys held in each, and that key groups can be created, read,
updated and removed, each holding a mix of keys from different wallets. The ACLs (plan 35) then iterate on this.

## Goals

- **Wallets view**: the registered wallets (id, label), how many of this chain's keys each holds, and on demand the
  keys the wallet itself holds (a popup wallet opens in the click).
- **Key groups table** (Name, Address, Keys, Wallets, e.g. `This browser ×1 · Simple wallet ×2`), with
  **New key group**.
- **Key group CRUD**: create (name + a first key from any wallet; deployed and listed in Aliases with kind
  `key-group`); read (the group's keys with a Wallet column: plan 33's Chain keys card made to work for any group);
  update (add a key from any registered wallet, remove one, signed by a member through the wallet holding their key);
  delete (unlist from Aliases; a contract can't be destroyed).
- **Walkthrough "Key groups across wallets"** on plan 33's engine, each step checked on the chain.

## Non-goals

- Contract changes (KeyGroup already records wallet ids and governs itself), the policy (plan 35), renaming a group or
  editing a key's metadata (t-178).

## Anti-goals

- Rebuilding what exists: KeyGroup, Aliases (listing, removal, kind), `install()`, `createWallets().list()`, the
  Chain keys card, ContractsPage are reused, not duplicated.
- Branching on wallet ids in app or workspace logic (plan 33's rule), except walkthrough checks.

## Approaches

- **A. Generalise what exists (chosen):** the workspace's `me`-only key methods take a group; key groups are Aliases
  entries of kind `key-group`; the Chain keys card takes a group. Smallest and reuses everything.
- **B. A new key-group registry contract.** Duplicates Aliases.
- **C. Wait for the policy.** Leaves the primary demo blocked on plan 35.

## Design

- **Who signs a group's change (until plan 35):** a KeyGroup governs itself, so the keys eligible for `add`/`remove`
  on group G are G's members; for any other contract, `me`'s (as today). Narrowed to the chosen wallet as plan 33 does.
  (**Claude's call**: read from the contract's own rule, not assumed.)
- **Create:** `install()` the KeyGroup (first key, its wallet id) under the given name with kind `key-group`, as the
  chain admin installs any contract today. **Delete:** `Aliases.remove(name)` (admin); `me` can't be removed.
- **Writer and deployer roles** are only added and removed for `me`'s keys, as today.
- **Walkthrough "Key groups across wallets"** (`key-groups-across-wallets`): 1. create a group with a This browser
  key; 2. add a Simple wallet key; 3. add a key by copy and paste; 4. remove the This browser key, signed through the
  Simple wallet. Checks read the group's keys and their wallet ids; the group's address is kept from step 1.

## Verifying

- Workspace: list key groups (`me` first); create; a group's `add`/`remove` eligible for its members only; delete
  unlists; `me` refused for delete; roles only for `me`.
- App: view helpers for the tables (wallet mix counts); the walkthrough's checks pass only after the change.
- **Browser check:** the walkthrough end to end with the simple wallet on 5181.

## Left to the builder

The tables' look (one shared style), copy, file layout.
