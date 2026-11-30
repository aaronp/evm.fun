# Root is born with `me`: rotate the root key, sign in from many devices — design

Date: 2026-11-27 · Status: draft for approval
Background: [`docs/identity.md`](../../identity.md) (Root, rotation and recovery). Builds on slice 1
([`2026-11-27-sessions-design.md`](2026-11-27-sessions-design.md), plan 29).

## Intent

A brand-new deployment starts with one key, `ROOT_ADMIN_KEY`. Aaron wants to:
1. start from a fresh deploy;
2. import that key into the app and see it as the first key of root's Profile (`me`);
3. add public keys made on other devices (and, soon, from an external wallet, a separate project that only says "use
   this public key as part of the identity");
4. remove the root key.

Every device whose key is in `me` can then sign in to root and sync it, issue access codes, and deploy a new chain
with a code. This is the base for integrating the external wallet and testing multi-device syncing.

The hosting service (the Cloudflare worker) only needs to know **where root is** and **where its Onboarding is**.
Who may do what is decided on chain, by the identity and ACL design.

## Goals

- **Root is born with identity.** Bootstrap creates root and, in the same run, its `me` KeyGroup (first key: the root
  key), Profile, Session and Onboarding. Onboarding's code issuers are `me`. ChainAccess's admin is `me`.
- **A KeyGroup can be a chain's admin.** Every key in it has the admin's rights: write, deploy, read, and the
  admin-only ChainAccess functions.
- **The worker asks the chain.** Listing root's invite codes (`GET codes`) is allowed for root's admin as ChainAccess
  sees it (so any `me` key), not for the `ROOT_ADMIN` setting.
- **The app shows root's keys.** The keys card (Add key, Remove) appears on root. Adding a key to `me` is all it takes
  to make it an admin; removing it takes that away.
- **Rotation works end to end** (the browser check below).

## Non-goals

- Policy, thresholds, recovery, the action inbox, and the other gaps from the critical review
  (`docs/identity.md`, "Root, rotation and recovery"). Next step, not this one.
- New chains born with `me`. A chain deployed with a code still makes its deployer the admin, as today; setting up
  identity there stays the slice 1 flow.
- Migrating an existing root (one with an AllowList). Existing deployments keep working as today; you get the new
  shape with a fresh deploy.
- Signing through an external wallet or a signing URL. Each device signs with the app's own key for it, generated or
  imported on that device; the wallet's part is to supply a public key for Add key.
- Changing how the worker finds root (the chain id `root`) or Onboarding (root's Aliases entry `onboarding`).

## Anti-goals

- Locking root. Removing a key must never leave `me` empty (KeyGroup already refuses its last key), and no state may
  leave ChainAccess with an admin nobody can act as.
- The removed root key keeping any power of its own: once out of `me` it can't write root, list or issue codes, or
  approve sessions. (Sessions it approved before removal live until they expire or are revoked; see Risks.) The worker's `ROOT_ADMIN` only matters while root doesn't exist.
- Breaking existing chains and the existing root: a ChainAccess whose admin is a plain key behaves exactly as today,
  and an Onboarding whose issuers are an AllowList still works.
- Bootstrap failing (or acting) after rotation: `make dev-services` reruns it, and the root key is no longer a member.

## Constraints

- Local only: `make clear-local` then `make dev-services` is the fresh deploy. No `wrangler deploy`; `make deploy` is
  Aaron's.
- The worker records each chain's ChainAccess and Aliases addresses at creation; the creator's bundled bytecode
  decides the version. So the new ChainAccess reaches only chains created by updated code (root included, on a fresh
  deploy), and the worker must keep working with older ChainAccess contracts.
- `checkSetup` stays: a chain's setup block is exactly the two creation txs (ChainAccess, Aliases) from the signer.
  Root's identity goes in the blocks after it.
- Contracts keep the house style of `ChainAccess.sol` / `KeyGroup.sol`.
- secp256k1 only; Add key takes an address or 0x04 public key, as today.

## Approaches

1. **Root is born with `me` (chosen).** Bootstrap sets up identity on root and points ChainAccess's admin and
   Onboarding's issuers at `me`. The fewest moving parts; it removes the AllowList and the worker's admin check, and
   with them two review findings (three key lists on root; `ensureOnboarding` assuming the root key deployed it).
2. **Migrate an existing root in the app.** Set up identity on root, `setAdmin(me)`, and a new AllowList entry kind
   that points at `me`. Works without a fresh deploy, but more steps and more contract surface; a fresh deploy is
   fine.
3. **Make one new key the admin** (`setAdmin(newKey)` and add it to the AllowList). Smallest, but only one device is
   ever admin, so no multi-device.

## Design

### Contracts (`packages/contracts`)

- **`KeyGroup`** implements `IAllows`: `allows(caller, bytes16, address)` is `isMember(caller)`. So Onboarding can
  take it as its issuers with no change to Onboarding.
- **`ChainAccess`**: `admin` may be a key or a KeyGroup.
  - `isAdmin(a)`: `a == admin`, or `admin` has code and `KeyGroup(admin).isMember(a)` (a call that reverts counts as
    no).
  - `onlyAdmin`, `canWrite`, `canRead` and `canDeploy` use `isAdmin` in place of `a == admin`, so every `me` key is a
    writer, deployer and reader without being listed.
  - `setAdmin` is unchanged (admin only), so `setAdmin(me)` hands the chain to the group.
  - `canCall` is unchanged. **Claude's call:** the selector argument proposed in `docs/identity.md` is dropped for
    now. Old chains would need a second signature and a fallback in the worker for an argument nothing uses yet;
    per-action rules can add a new function when they come.

### Bootstrap (`packages/node/scripts/bootstrap.ts`, `packages/node/src/onboarding.ts`)

On a worker with no root, with `ROOT_ADMIN_KEY`:
1. Create root with the usual two setup txs (unchanged).
2. In the next block(s), as the root key:
   - deploy `KeyGroup(rootKey, 'secp256k1', 'root admin', '')`, `Profile(me)`, `Session(profile)`,
     `Onboarding(issuers = me)`;
   - register them in root's Aliases as `me`, `profile`, `sessions`, `onboarding`, with the same recipes the app's
     Set up identity uses, so the app sees them as its own;
   - `ChainAccess.setSessions(sessions)`, then `ChainAccess.setAdmin(me)` last.
3. Step 2 is one submit (one block), with `onboarding` registered just before `setAdmin(me)`. **Claude's call:**
   bootstrap reads only `GET /health` to decide, so it needs no rights on root:
   - no root: create it, then step 2;
   - root, no `onboarding`: step 2 (a fresh root whose identity block never landed);
   - root and `onboarding`: done, send nothing. Report `admin` (the `me` group, or on an old root the plain key).
   This is what makes reruns after rotation safe. A block whose txs partly reverted fails loudly (`mined()` throws);
   locally, `make clear-local` starts again.
4. `ROOT_ADMIN_KEY` is generated into the env file only when there is no root yet; with a root, a missing key is
   fine (bootstrap only reads).

`ensureOnboarding`'s scan of the admin's nonces goes; the AllowList is no longer deployed. (Old deployments already
have theirs; nothing reads it except through Onboarding.)

### Worker (`packages/node`)

- **`GET codes`** (root's ChainAccess invites, used by `packages/web`'s codes panel; the app's Onboarding page reads
  Onboarding's codes from the chain itself and doesn't use it): allowed when root's ChainAccess `isAdmin(signer)` is
  true, instead of `signer == ROOT_ADMIN`. On a ChainAccess without `isAdmin` (absent, as `acl.ts` already detects),
  `admin() == signer`. 403 otherwise, same message. **Claude's call:** invites are admin-only on ChainAccess, so the
  same check gates listing them.
- **`ROOT_ADMIN`** stays only for creating root when there is none. **Claude's call**: something off chain has to
  authorise the very first block, and this is it.
- **The access list** (display only: `service.ts` `nodes()`, `acl.ts` `list()`; the gate calls `canWrite`,
  `canDeploy`, `canCall`): when the admin is a KeyGroup, `admin` stays the group's address and each of its keys is a
  member with `role: 'admin'` (each once). **Claude's call**, so `packages/web` (which reads `admin`) keeps working
  unchanged.
- Nothing in the gate changes: `isAdmin` inside the contract covers it.

### Workspace and app (`packages/workspace`, `packages/app`)

- **I'm the admin** (`me === 'admin'`) when the admin is my key, or a member with role `admin` is me
  (`workspace.access()` stops dropping those members for the check, and keeps hiding them from the members list
  only when they're the plain-key admin).
- **`isIssuerOn`** is unchanged in shape: it already calls `issuers().allows(me, …)` and `canWrite(me)`, which now
  works for `me`.
- **Root's identity card** shows on root (the `c.id !== 'root'` guards in `ChainDetail.tsx` go for the identity and
  sessions cards). Its Set up action never shows on root, since root is born set up.
- **Add key** on a chain whose admin is its `me` group only adds the key to `me`. On other chains (admin is a key) it
  also adds the deployer role, as today. **Remove** likewise only removes from `me` there.
- **Removing your own key** is allowed while another key remains; the card warns first ("this device will lose
  access to this chain"), since it's how the root key is rotated out.
- **Root's access card** (`AccessSection`) stays hidden on root: on root, access is `me`. **Claude's call**, to keep
  one way of granting root access.

## Risks

- **`isAdmin` calls into another contract on every request.** A KeyGroup that reverts makes the chain refuse its
  members; only `setAdmin` to a KeyGroup is supported, and bootstrap is the only place that sets it.
- **Removing the last device you hold** locks you out of root even though `me` still has keys (on devices you no
  longer have). The warning above, and recovery in the next step.
- **Sessions outlive the key that approved them** (review finding S3): a session the root key approved before it was
  removed keeps working until it expires or is revoked. Accepted for this step (revoke it from the Sessions card);
  the fix (`allows` checking `approvedBy` is still in `me`) comes with the security step.
- **A stolen `me` key can remove the others** (review finding D4). Accepted for this step; recovery and thresholds
  come next.
- **The old `ROOT_ADMIN_KEY` in `.env.local`** is inert after rotation, but bootstrap still reads it; it must not
  generate or require it to be a member.

## Verifying

- Contract tests: ChainAccess with a KeyGroup admin (member writes, deploys, reads and runs admin functions;
  non-member doesn't; a removed key loses all of it; a plain-key admin unchanged); KeyGroup `allows`; Onboarding with
  `me` as issuers.
- Worker tests: `GET codes` for a `me` key, for a removed key (403) and on a plain-key-admin root; a session key on a
  chain with the old ChainAccess still works; bootstrap on an empty worker produces the aliases and admin above, a
  root with no `onboarding` gets its identity block, and a rerun after the root key is removed sends nothing.
- App render tests: the keys card on root, Add key without the deployer role on a group-admin chain, the
  remove-own-key warning.
- **Browser check** (local):
  1. `make clear-local`, `make dev-services`, `make app`.
  2. Import `ROOT_ADMIN_KEY` in the app, open root: its keys card lists "root admin".
  3. In a second browser profile, generate a key and copy its address; add it to root's keys from the first.
  4. In the second profile, open root: it syncs, and the Onboarding page lists and issues codes.
  5. Remove the root key from the second profile (or the first): the first profile, signed in as the root key, is
     refused; the second still works.
  6. From the second profile, issue a code and deploy a new chain with it.

## Left to the builder

Gas limits, how bootstrap batches its txs into blocks, the exact copy of the warning, test layout, and whether
`isAdmin` checks for code with `code.length` or a try/catch alone.
