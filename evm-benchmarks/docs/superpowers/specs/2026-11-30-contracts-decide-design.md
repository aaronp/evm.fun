# The contracts decide — design (short)

Date: 2026-11-30 · Status: approved (Aaron) · Plan 44 (A); B (one way of talking to every chain) follows as its own design

## Intent

Aaron: "We don't want any logic around 'is this local' vs 'is this deployed' — they are all smart contracts, governed
by the solidity logic." The one special case is the Cloudflare worker for root's Onboarding: "can we generate an access
code?" = the signing key is in the key group passed to Onboarding's constructor (already so on chain).

Trigger: the ＋ to add a key group was missing because a local chain's install permission compared "You" with `by`,
the key this browser recorded as the chain's creator; generating a key had made the new key "You".

## Goals (A — permissions only)

- **Every permission question is answered by the chain's contracts, the same on every chain:**
  - install, uninstall, Set up this chain, grant access, deploy, retry → `ChainAccess.isAdmin(You)` (Aliases defers to
    ChainAccess);
  - policy-guarded contracts (Key entries) → `Policy.allows(You, contract, action)` (as `eligible` already does);
  - a key group's add/remove → `KeyGroup.isMember(You)`;
  - root's access codes → Onboarding's issuers group (unchanged; the worker's special case stays).
- **Remove** `byOther`, the use of `ChainRecord.by` for permissions, the `admin only` / `deployed by …; switch to that
  key to retry` refusals built on it, and `canInstall`'s local branch. (`by` may stay in storage as data; nothing
  decides on it.)
- **New chains are governed by `admins`:** the bootstrap calls `ChainAccess.setAdmin(admins)` (as root's points at
  `me`), so adding a key to `admins` makes it a chain admin. Existing chains keep their single-key admin.
- **Not allowed → visible and explained**, never hidden: the ＋ and `+ Install` show disabled with the reason on hover:
  - not a chain admin: `Only members of <group> can add here.` (the admin key group's alias), or
    `Only <short key> can add here.` when the admin is a single key;
  - key group add/remove when not a member: `Only members of <group> can change it.`;
  - Key entries without a policy signer: `Only admins can change key entries.` (existing copy);
  - signed out (plan 38c): `Sign in to add` (unchanged).
- **Generate no longer switches "You"** (Claude's call, Aaron approved the design): a new key appears in Wallets; "You"
  changes only from the profile menu.

## Non-goals

- B: hiding where a chain's node runs behind one interface (next design).
- Repointing an existing chain's ChainAccess admin from the UI.
- Changing the worker's ACL (it already reads ChainAccess).

## Approaches

- **A then B (chosen by Aaron).** A is small and fixes the missing ＋; B removes the transport branches.
