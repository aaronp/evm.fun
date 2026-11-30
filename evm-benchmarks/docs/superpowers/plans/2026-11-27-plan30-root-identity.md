# Root born with `me` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fresh deployment's root chain is born with a `me` KeyGroup (first key: `ROOT_ADMIN_KEY`) as its ChainAccess admin and Onboarding issuers, so you can add keys from other devices in the app, remove the root key, and keep running root (sync, issue codes, deploy chains) from the new keys.

**Architecture:** `ChainAccess` accepts a KeyGroup as `admin` (`isAdmin`, `admins()`); `KeyGroup` implements `IAllows` and lists `members()`. Bootstrap's `ensureOnboarding` becomes `ensureRootIdentity`: one block deploying KeyGroup, Profile, Session, Onboarding(me), their aliases, `setSessions`, then `setAdmin(me)`. The worker gates `GET codes` on `isAdmin` and lists group keys as admins. Workspace and app treat a member of the admin group as the admin and show root's keys.

**Tech Stack:** Solidity 0.8 (`packages/contracts/build.ts`), TypeScript, Bun test, viem, webevm, React, Vite.

**Spec:** `docs/superpowers/specs/2026-11-27-root-identity-design.md` (binding; read it). Background: `docs/identity.md` ("Root, rotation and recovery").

## Global Constraints

- `KeyGroup` additions (exact): `contract KeyGroup is IAllows`; `function allows(address caller, bytes16, address) external view returns (bool)` = `isMember(caller)`; `function members() external view returns (address[] memory)` (the keys' addresses, in `keys()` order). Nothing else in KeyGroup changes.
- `ChainAccess` additions (exact):
  - `function isAdmin(address a) public view returns (bool)`: `a == admin`, or `admin.code.length > 0` and `IKeyGroup(admin).isMember(a)` via try/catch (a revert is false).
  - `function admins() external view returns (address[] memory)`: `IKeyGroup(admin).members()` when `admin` has code (a revert gives `[admin]`), else `[admin]`.
  - `onlyAdmin`, `canRead`, `canWrite`, `canDeploy` use `isAdmin(a)` where they use `a == admin` today. `onlyAdmin`'s revert stays `admin only`.
  - `setAdmin`, `canCall` and every other signature unchanged. No selector argument (spec: dropped).
- Root identity (exact), built by `ensureRootIdentity` as the root key, in **one submit**, in this order:
  1. deploy `KeyGroup(rootKey, 'secp256k1', 'root admin', '')`;
  2. deploy `Profile(me)`; 3. deploy `Session(profile)`; 4. deploy `Onboarding(me)`;
  5. `Aliases.register` `me`, `profile`, `sessions` with recipes `builtin:<id>;sha256=<lowercase hex sha256 of the bytecode>` for ids `key-group`, `profile`, `sessions` (the format of `packages/workspace/src/recipes.ts` `formatRecipe`);
  6. `ChainAccess.setSessions(sessions)`; 7. `Aliases.register('onboarding', onboarding, '', '', 0x0)` (as today); 8. `ChainAccess.setAdmin(me)`.
- Bootstrap decides from `GET /health` only (no signed reads): no root → create root (setup unchanged), then the root identity block; root and `onboarding === null` → the root identity block; root and `onboarding` set → send nothing. `ROOT_ADMIN_KEY` is generated into the env file only when `health().root` is null.
- `GET codes`: allowed when ChainAccess `isAdmin(signer)` is true; on a ChainAccess without `isAdmin` (the `absent()` test in `acl.ts`), when `admin() == signer`. Refusal unchanged: `403 only the root admin can list codes`.
- Access list (`nodes()`): `admin` stays ChainAccess's `admin` address (a KeyGroup's on a group-admin chain). Members with `role: 'admin'` are `admins()` (absent → `[admin]`), each once; writers and readers as today, minus those.
- Workspace: `me === 'admin'` when `isMe(v.admin)` or a `role: 'admin'` member is me. On a chain where ChainAccess `admin` equals the identity's `keyGroup`, `addKey` sends only `KeyGroup.add` and `removeKey` only `KeyGroup.remove`; elsewhere as today (`addDeployer` / `removeWriter` too).
- App: root shows the keys card (`ChainKeysCard`) and the Sessions card; `IdentityCard` (Set up) never shows on root; root's `AccessSection` stays hidden. Removing this device's own key keeps its confirm, worded: `This device will lose access to <chain>. Remove its key?` (exact).
- Old chains and the existing root behave as today: a plain-key admin; an Onboarding whose issuers are an AllowList.
- Dev: local only (`make clear-local`, `make dev-services`, `make app`); never `wrangler deploy`/`login`; never start servers on 5173, 5174, 8080 or 3025 in tests. App tests run one file at a time. Never print private keys.
- Commits: `git add` new files only, then `git commit --only -m "<msg>" -- <paths>`; message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git add .` / `git add -N`. Never commit `design/`, `.env.*`, `.run/`, the root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`.

## Review Focus

1. The root key removed from `me` → it can't write, read or list codes on root, and `ensureRootIdentity` rerun with it sends nothing and doesn't throw (Task 2 test).
2. A group-admin chain whose `me` key was just added → that key writes, deploys, reads and runs admin functions with no ChainAccess role of its own (Task 1 test; Task 2 worker test).
3. An old chain (ChainAccess from before this plan) → `GET codes` by its plain admin still 200, `nodes()` still lists the admin (Task 2 test with `ChainAccess.v3.json`).
4. Removing a key that's also the one you're signed in as, on root → confirm shown first; afterwards the app shows you as not a member, without a crash (Task 4 test).
5. `workspace.access()` on root for a `me` member who isn't the KeyGroup address → `me === 'admin'`, and the KeyGroup address itself isn't shown as a person (Task 3 test).

---

### Task 1: Contracts — KeyGroup as admin

**Files:**
- Create: `packages/node/test/ChainAccess.v3.json` (copy of the **current** `packages/contracts/artifacts/ChainAccess.json`, made before changing it, for Task 2's old-chain tests)
- Modify: `packages/contracts/src/KeyGroup.sol`, `packages/contracts/src/ChainAccess.sol`; regenerate artifacts (`bun build.ts`); `packages/contracts/chainaccess.test.ts`, `packages/contracts/sessions.test.ts`, `packages/contracts/onboarding.test.ts`

**Interfaces — Produces:** `KeyGroup.allows`, `KeyGroup.members`, `ChainAccess.isAdmin`, `ChainAccess.admins` exactly as in Global Constraints, from `@evmb/contracts`.

- [ ] Step 1: Copy the ChainAccess artifact to `packages/node/test/ChainAccess.v3.json`.
- [ ] Step 2: Tests (keys A, B, C; KeyGroup kg = KeyGroup(A)):
  - KeyGroup: `allows(A,0,0)` true, `allows(B,0,0)` false; `members()` is `[A]`, then `[A,B]` after `add(B)`.
  - ChainAccess deployed by A, then `setAdmin(kg)`:
    - `admin()==kg`; `isAdmin(A)` true; `admins()` is `[A]`;
    - A runs `addWriter(C)` (admin function) → ok; B's `addWriter` reverts `admin only`;
    - A adds B to kg → B's `canWrite`, `canDeploy`, `canRead`, `isAdmin` true and B runs `setReadOpen(true)`; `admins()` is `[A,B]`;
    - B removes A from kg → A's `canWrite`, `canRead`, `isAdmin` false, and A's `addWriter` reverts `admin only`;
    - `setAdmin` to a contract with no `isMember` (e.g. the Aliases) → `isAdmin(anyone)` false, `admins()` is `[that address]` (no revert).
  - ChainAccess with a plain-key admin: `isAdmin(admin)` true, `admins()` is `[admin]`; existing tests pass unchanged.
  - Onboarding(kg): A `issue`s a code; C's `issue` reverts `issuers only`.
- [ ] Step 3: FAIL. Step 4: implement (a minimal `IKeyGroup { isMember; members }` interface inline in ChainAccess.sol), `bun build.ts`. Step 5: `cd packages/contracts && bun test` PASS.
- [ ] Step 6: Commit `feat(contracts): a KeyGroup can be ChainAccess admin and Onboarding issuers`.

### Task 2: Node — root identity bootstrap, `GET codes`, access list

**Files:**
- Modify: `packages/node/src/onboarding.ts` (`ensureOnboarding` → `ensureRootIdentity`), `packages/node/src/index.ts` (export), `packages/node/scripts/bootstrap.ts`, `packages/node/src/router.ts` (`GET codes`), `packages/node/src/acl.ts` (`list()` gains `admins`), `packages/node/src/service.ts` (`nodes()`), `packages/node/test/router-onboarding.test.ts`, `packages/node/test/acl.test.ts`, `packages/workspace/test/harness.ts`, `packages/workspace/test/onboarding.test.ts`
- Create: `packages/node/test/root-identity.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
// onboarding.ts (replaces ensureOnboarding; the AllowList is no longer deployed)
export async function ensureRootIdentity(client: NodeClient, rootKey: LocalAccount): Promise<{ admin: Address; onboarding: Address }>
// acl.ts: list() also returns
admins: Address[]   // ChainAccess.admins(); [admin] when absent
// workspace test harness: startWorker() returns `me` (root's KeyGroup) in place of `allowList`
```

- [ ] Step 1: Tests.
  - `root-identity.test.ts` (in-process worker, pattern of `router-onboarding.test.ts`):
    - empty worker, root created, `ensureRootIdentity(client, root)` → `health().root.admin` is the `me` alias's address; root's Aliases has `me`, `profile`, `sessions` with recipes matching `^builtin:(key-group|profile|sessions);sha256=[0-9a-f]{64}$` and `onboarding`; ChainAccess `sessions()` is the `sessions` alias; Onboarding `issuers()` is `me`; it returns `{ admin: me, onboarding }`;
    - a second call sends nothing (root's head unchanged) and returns the same;
    - root adds key B to `me`, B removes root → `ensureRootIdentity(client-as-root, root)` sends nothing, doesn't throw, returns `{ admin: me, … }` (Review Focus 1);
    - after that: root's `GET state` → 403, `GET codes` → 403 `only the root admin can list codes`, a submit → 403; B's `GET codes` → 200, B's submit and a contract creation are mined (Review Focus 2);
    - `GET nodes` as B: `admin` is `me`; members with `role: 'admin'` are exactly `[B]`.
  - **Old chain** (a chain whose setup uses `test/ChainAccess.v3.json`, as plan 29's v2 test does): its admin's `GET nodes` lists it as the one `admin` member, and `acl.list().admins` is `[admin]` (Review Focus 3). Old root's `GET codes` by its plain admin → 200 (a root created with the v3 ChainAccess and no root identity).
  - `router-onboarding.test.ts`: use `ensureRootIdentity`; issuer-only checks use `me` membership instead of the AllowList; the existing redeem/refusal tests pass unchanged.
  - Workspace harness: `startWorker()` uses `ensureRootIdentity`; `onboarding.test.ts` makes Carl an issuer with `adminCall(w.me, KeyGroup.abi, 'add', [carl.address, 'secp256k1', 'carl', ''])` in place of the AllowList `add`.
- [ ] Step 2: FAIL. Step 3: implement.
  - `ensureRootIdentity`: the Global Constraints order and decisions; contract addresses predicted from the root key's nonce (as `ensureOnboarding` does); sha256 via `crypto.subtle`; `mined()` on the submit; then check `health().root.admin` is the predicted `me`, else throw `root identity set-up failed: …`.
  - `bootstrap.ts`: `health()` first; `ensureKey` only when no root; when root and `onboarding` are set, print the report without needing `ROOT_ADMIN_KEY`.
  - `GET codes` and `nodes()` per Global Constraints, with `absent()` fallbacks.
- [ ] Step 4: `cd packages/node && bun test` PASS; `cd packages/workspace && bun test test/onboarding.test.ts` PASS (then each other workspace test file that imports the harness).
- [ ] Step 5: Commit `feat(node): root is born with me; codes and access follow ChainAccess admins`.

### Task 3: Workspace — the admin group

**Files:**
- Modify: `packages/workspace/src/workspace.ts` (`access`, `addKey`, `removeKey`), `packages/workspace/test/identity.test.ts`, `packages/workspace/test/access.test.ts`

**Interfaces:**
- Consumes: Task 2 (`startWorker().me`, `nodes()` admin-role members).
- Produces: `AccessView` unchanged in shape; `addKey(id, raw, name)` / `removeKey(id, key)` unchanged signatures.

- [ ] Step 1: Tests (harness root, workspace for key B added to root's `me` by the root key):
  - `access('root')` for B → `me === 'admin'`; `members` doesn't contain the KeyGroup address; B appears once (Review Focus 5).
  - `addKey('root', C, 'phone')` as B → one tx, only `KeyGroup.add` (no `addDeployer`); C can then submit to root; `removeKey('root', C)` → only `KeyGroup.remove`; C's submit is then 403.
  - On a code-deployed chain with identity set up (admin a plain key), `addKey` still sends `addDeployer` too (the existing test passes).
  - `isIssuer()` for B → true; for C (never added) → false.
- [ ] Step 2: FAIL. Step 3: implement; the group-admin check is ChainAccess `admin()` vs the identity's `keyGroup`, read once per action. Step 4: `cd packages/workspace && bun test` file by file PASS.
- [ ] Step 5: Commit `feat(workspace): a member of the admin group is the admin`.

### Task 4: App — root's keys

**Files:**
- Modify: `packages/app/src/App.tsx` (identity read on root; `chainKeys` on root), `packages/app/src/chains/ChainDetail.tsx` (`c.id !== 'root'` guards for the identity and sessions cards), `packages/app/src/identity/IdentityCard.tsx` (`ChainKeysCard` confirm copy), `packages/app/test/identity.test.tsx`, `packages/app/test/chains.test.tsx`

**Interfaces — Consumes:** Task 3's `access`, `addKey`, `removeKey`, `identity` (unchanged signatures).

- [ ] Step 1: Tests:
  - `ChainDetail` for root with an identity (on, keys [root admin, B]) and `me` B → the Sessions card renders; `IdentityCard`'s Set up button doesn't; `AccessSection` doesn't.
  - `ChainKeysCard` for root, `me` = a listed key → Remove on it shows `This device will lose access to root. Remove its key?`; confirming calls `onRemove`; after the identity is re-read without that key, the card renders the list with no Remove for this device and no error (Review Focus 4).
  - The You page offers root's keys card (Show keys) when root is opened.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: `cd packages/app && bun test test/identity.test.tsx` and `bun test test/chains.test.tsx` PASS; `bun run build` (or the package's typecheck script) passes.
- [ ] Step 5: Commit `feat(app): root's keys and sessions on the chain and You pages`.

### Task 5: Docs, ADR, risks, board

**Files:**
- Modify: `docs/adr/decisions.md`, `docs/risks/risks.md`, `docs/board/board.md`, `packages/app/README.md`, `packages/node/README.md`, `docs/identity.md` (status line)

- [ ] Step 1:
  - **ADR:** a new entry: root is born with `me`; a ChainAccess admin may be a KeyGroup; the worker's `ROOT_ADMIN` only authorises creating root; `GET codes` follows `isAdmin`. Note what it amends (ADR-0025's signer-only gate is unchanged).
  - **Risks:** add (unrated, for Aaron): sessions outlive the key that approved them (review S3); a stolen `me` key can remove the others (D4); removing the last key you hold locks you out though `me` still has keys; an `admin` set to a contract that isn't a KeyGroup locks admin functions.
  - **Board:** a card in Doing, "Root born with me (rotation, multi-device)", with an unticked browser check: the spec's six steps, run by Aaron with `make clear-local`, `make dev-services`, `make app`.
  - **READMEs:** app: to issue codes, import `ROOT_ADMIN_KEY`, open root, add your devices' keys under Your keys, then optionally remove the root key; node: bootstrap creates root with its identity, and reruns only read `/health`.
  - `docs/identity.md` status: this step built (plan 30).
- [ ] Step 2: Commit `docs: root born with me — ADR, risks, board, READMEs`.
