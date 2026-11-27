# Sessions, slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Another site (welive.here) makes its own key, gets a session approved on mychain.dev, and can then read and write only the one contract it was granted on your cloud chain.

**Architecture:** New contracts `KeyGroup`, `Profile` and `Session`. `ChainAccess` gains `sessions` and `canCall`. The worker's submit path checks each tx's target for a non-member signer, and a new `POST call` route reads one contract. Workspace methods set up identity, manage `me` keys and sessions. The app gets Set up identity, keys on the You page, a Sessions card and a standalone approval page. A local test page plays welive.here.

**Tech Stack:** Solidity 0.8 (`packages/contracts/build.ts`), TypeScript, Bun test, viem, webevm, React 18, Vite.

**Spec:** `docs/superpowers/specs/2026-11-27-sessions-design.md` (binding; read it). Background: `docs/identity.md`.

## Global Constraints

- secp256k1 only. Request auth stays as in `packages/node/src/auth.ts`.
- `KeyGroup` (exact):
  - `struct Key { address key; string algorithm; string name; string signingUrl; uint64 addedAt; }`;
  - `constructor(address key, string algorithm, string name, string signingUrl)`;
  - `add(address key, string algorithm, string name, string signingUrl)`, `remove(address key)`, `keys() returns (Key[])`, `isMember(address) returns (bool)`;
  - members only, revert `members only`; other reverts `key exists`, `no such key`, `last key`;
  - events `KeyAdded(address indexed key, string name)`, `KeyRemoved(address indexed key)`.
- `Profile` (exact):
  - `constructor(address me_)`; `me() returns (address)`; `metadata() returns (string)`, `setMetadata(string)`;
  - `setGroup(string name, address group)`, where zero removes; `group(string) returns (address)`, `groups() returns (string[], address[])`;
  - writes only by members of `me`, revert `me only`; `setGroup("me", …)` reverts `me is reserved`;
  - events `GroupSet(string name, address group)`, `MetadataSet()`.
- `Session` (exact):
  - `struct Grant { address target; bool read; bool write; }`;
  - `struct Info { address key; bytes32 siteHash; uint64 expiry; bool chainWrite; Grant[] grants; address approvedBy; uint64 approvedAt; bool revoked; }`;
  - `constructor(address profile_)`; `approve(address key, bytes32 siteHash, uint64 expiry, bool chainWrite, Grant[] grants)`, `revoke(address key)`, `get(address) returns (Info)`, `all() returns (Info[])`, `allows(address key, address target, bool write, uint64 at) returns (bool)`;
  - writes only by members of the Profile's `me`, revert `me only`;
  - other reverts: `bad expiry` (expiry ≤ block.timestamp), `too many grants` (> 32), `key belongs to another site` (re-approve with a different siteHash), `no such session`;
  - re-approving the same key replaces its session and clears `revoked`;
  - `allows` is true only when: not revoked, `at < expiry`, a grant for `target` has the flag, and for a write also `chainWrite`;
  - events `Approved(address indexed key, bytes32 siteHash, uint64 expiry)`, `Revoked(address indexed key)`.
- `ChainAccess` additions (exact): `sessions() returns (address)`; `setSessions(address)`, admin only, event `Sessions(address)`, zero = off; `canCall(address a, address target, bool write, uint64 at) returns (bool)` = (write ? `canWrite(a)` : `canRead(a)`) or (sessions ≠ 0 and `Session(sessions).allows(a, target, write, at)`). Existing functions unchanged.
- `siteHash = keccak256(abi.encode(string origin, address key))`. `origin` is the browser's `event.origin`, e.g. `http://localhost:5180`.
- `abiHash(abi) = keccak256(utf8(sorted function signatures "name(type,…)" joined by "\n"))`. Functions only; tuple types in canonical form (viem `formatAbiItem`, minus the `function ` prefix and any modifiers).
- `at` in every worker check is the worker's clock (`now()` in router.ts), never the head block's timestamp.
- Worker refusals (exact):
  - creation by a non-member: `<signer> can't deploy contracts on this chain` (per tx, `invalid`);
  - non-granted write: `<signer> can't write to <to> on this chain` (per tx, `invalid`);
  - call: `403 <signer> can't read <to> on this chain`;
  - call body: `400 to must be an address`, `400 data must be hex`;
  - call revert: `422 {"error": "<reason>"}`.
- Old chains: a ChainAccess with no `canCall` (absent function, the `absent()` test in `acl.ts`) means sessions are off and behaviour is exactly as today. When `canCall` exists but `sessions()` is zero, behaviour is also as today.
- Alias names (exact): `me` (KeyGroup), `profile`, `sessions`. Built-in recipe ids: `key-group`, `profile`, `sessions`.
- Messages (version 1, exact keys):
  - request `{ type: 'evmb:session-request', v: 1, id: string, key: Address, want: { name: string, abiHash: Hex, market?: string }, ttl: number }` (ttl in seconds);
  - replies `{ type: 'evmb:session', v: 1, id, node: string, chain: string, contract: Address, expiry: number, chainWrite: boolean }` and `{ type: 'evmb:session-refused', v: 1, id, reason: string }`;
  - the page posts `{ type: 'evmb:ready' }` to `window.opener` on load.
- Approval page: opened as `<app>?approve`. It accepts messages only where `event.source === window.opener`, records `event.origin`, and replies only with `targetOrigin = that origin`, never `'*'`. A repeated `id` is ignored. Duration choices: 1 hour, 1 day, 7 days, 30 days; the default is the smallest choice ≥ ttl, capped at 30 days. `chain-write` defaults on.
- Market entry (exact): id `open-kv`, name `Open key–value store`, type `Storage`, version `v0.1`, contract `OpenKeyValueStore`, source `OpenKeyValueStore.sol`, routes `OpenKeyValueStore.routes.json`, desc `String keys and values; who may write is left to the chain.`
- Adding a `me` key also calls `ChainAccess.addDeployer(key)` (which adds a writer). Removing it also calls `removeWriter(key)` (which drops deploy).
- Dev: never start servers on 5173, 5174, 8080 or 3025. The welive page serves on 5180. No `wrangler deploy`/`login`. App tests run one file at a time. Never print private keys.
- Commits: `git add` new files only, then `git commit --only -m "<msg>" -- <paths>`; message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git add .` / `git add -N`. Never commit `design/`, `.env.*`, `.run/`, the root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`.

## Review Focus

1. A session that expired with no block mined since → refused at submit and at call, because the worker's clock is used (Task 2 test).
2. One submit from a session key mixing a granted target, an ungranted target and a creation → only the granted tx is mined, and the other two are refused per tx with their exact reasons (Task 2 test).
3. A session key on `GET state`, `GET blocks`, `GET subscribe`, `GET nodes`, `GET ` (info) → 403 as a non-reader; the session never widens chain-wide reads (Task 2 test).
4. A session request posted from a window that isn't the opener, or a second request with the same `id` → ignored; replies never go to `'*'` (Task 5 test on the pure message handler).
5. Re-approving a key that already has a session for another site → reverts `key belongs to another site`, and the approval page shows that reason without a reply posting success (Task 1 test; Task 5 test).

---

### Task 1: Contracts — KeyGroup, Profile, Session, ChainAccess sessions

**Files:**
- Create: `packages/contracts/src/{KeyGroup,Profile,Session}.sol`, `packages/contracts/sessions.test.ts`, `examples/market/OpenKeyValueStore.sol` (KeyValueStore without `writers`/`addWriter`/`removeWriter`/`onlyWriter`), `packages/node/test/fixtures/OpenKeyValueStore.json` (its ABI + bytecode, compiled once like plan 28's KeyValueStore fixture), `packages/node/test/ChainAccess.v2.json` (a copy of the **current** `artifacts/ChainAccess.json`, made before changing it, for Task 2's old-chain test)
- Modify: `packages/contracts/src/ChainAccess.sol`, `packages/contracts/index.ts` (export `KeyGroup`, `Profile`, `Session`), `build.ts` if it lists sources; regenerate artifacts; `packages/contracts/chainaccess.test.ts`

**Interfaces — Produces:** `KeyGroup`, `Profile`, `Session`, updated `ChainAccess`: `Contract` objects (ABI + bytecode) from `@evmb/contracts`, with exactly the Global Constraints signatures.

- [ ] Step 1: Tests (style of `chainaccess.test.ts`, keys A, B, C):
  - KeyGroup(A): `isMember(A)`; B's `add` reverts `members only`; A adds B, so `keys()` has 2 and emits `KeyAdded`; `add(B)` again reverts `key exists`; A removes B; removing A (the last key) reverts `last key`; removing an unknown key reverts `no such key`.
  - Profile(kg): `me()==kg`; B's `setGroup` reverts `me only`; A's `setGroup("me", x)` reverts `me is reserved`; `setGroup("social", x)` → `group("social")==x`, and `groups()` lists it; `setGroup("social", 0)` removes it.
  - Session(profile):
    - B's `approve` reverts `me only`;
    - A approves C (siteHash h, expiry t+100, chainWrite true, grants [{T1, read, write}, {T2, read only}]);
    - `allows(C,T1,true,t+1)` true; `allows(C,T2,true,t+1)` false; `allows(C,T2,false,t+1)` true; `allows(C,T3,false,t+1)` false; `allows(C,T1,true,t+100)` false (expiry);
    - re-approve C with chainWrite false → `allows(C,T1,true,…)` false;
    - re-approve C with siteHash h2 reverts `key belongs to another site`;
    - expiry ≤ now reverts `bad expiry`; 33 grants revert `too many grants`;
    - `revoke(C)` → all `allows` false and `get(C).revoked`; re-approving with h clears `revoked`; revoking an unknown key reverts `no such session`;
    - `all()` lists C.
  - ChainAccess:
    - `sessions()==0`; `canCall(writer,T,true,…)` true; `canCall(stranger,T,false,…)` false (`readOpen` off) and true with `readOpen` on;
    - non-admin `setSessions` reverts;
    - after `setSessions(session)`, `canCall(C,T1,true,t+1)` true, `canCall(C,T3,true,t+1)` false;
    - `setSessions(0)` → false again.
- [ ] Step 2: FAIL. Step 3: implement (1-based index maps as in `ChainAccess.sol`; `ISession`/`IKeyGroup`/`IProfile` minimal interfaces inline), then `bun build.ts`. Step 4: `cd packages/contracts && bun test` PASS (all files).
- [ ] Step 5: Commit `feat(contracts): KeyGroup, Profile, Session and ChainAccess sessions (t-151)`.

### Task 2: Node — the session gate, `POST call`, and the shared session module

**Files:**
- Create: `packages/node/src/sessions.ts`, `packages/node/test/sessions.test.ts`, `packages/node/test/router-sessions.test.ts`
- Modify: `packages/node/src/acl.ts`, `service.ts` (`#submit`, new `callAs` read for the route), `router.ts` (route `POST call` in `known`), `client.ts` (`NodeClient.call`), `index.ts` (export `sessions.ts`)

**Interfaces:**
- Consumes: Task 1 contracts.
- Produces:
```ts
// sessions.ts (pure; also used by the app and the welive page)
export type SessionRequest = { type: 'evmb:session-request'; v: 1; id: string; key: Address; want: { name: string; abiHash: Hex; market?: string }; ttl: number }
export type SessionReply = { type: 'evmb:session'; v: 1; id: string; node: string; chain: string; contract: Address; expiry: number; chainWrite: boolean }
export type SessionRefused = { type: 'evmb:session-refused'; v: 1; id: string; reason: string }
export const MAX_SESSION_S = 30 * 86400
export function abiHash(abi: Abi): Hex
export function siteHash(origin: string, key: Address): Hex
export function parseSessionRequest(data: unknown): SessionRequest | null   // null on anything malformed
// acl.ts: ACL gains
canCall(a: Address, target: Address, write: boolean, at: number): Promise<boolean | null>   // null = ChainAccess has no canCall
// client.ts
NodeClient.call(chain: string, to: Address, data: Hex): Promise<Hex>   // throws with the worker's error text
```

- [ ] Step 1: Tests.
  - `sessions.test.ts`:
    - `abiHash` is order-independent (same ABI with functions shuffled → same hash) and ignores events; it differs when one input type differs;
    - `siteHash` equals `keccak256(encodeAbiParameters([{type:'string'},{type:'address'}],[origin,key]))`;
    - `parseSessionRequest` accepts the exact v1 shape and rejects a wrong `type`, `v: 2`, a bad address, a non-hex `abiHash`, and a negative or non-integer `ttl`.
  - `router-sessions.test.ts` (pattern of `router-api.test.ts`, `ChainHost` with an injectable clock). Set up: deploy KeyGroup/Profile/Session as admin A, `setSessions`, deploy two `OpenKeyValueStore` fixtures T1, T2 and a third, T3, approve session key S: T1 read+write, T2 read, chainWrite, expiry clock+3600. Then:
    - S submits a tx to T1 → mined.
    - S submits [T1 tx, T2 tx, creation] in one request → T1 mined; T2 `refused` `S can't write to T2 on this chain`; creation `refused` `S can't deploy contracts on this chain` (Review Focus 2).
    - S `POST call` T2 view → 200 with the result; T3 → 403 `S can't read T3 on this chain`; calldata with an unknown selector → 422; `{to:'x'}` → 400 `to must be an address`; `{data:'zz'}` → 400 `data must be hex`.
    - S on `GET state`, `GET blocks`, `GET subscribe`, `GET nodes`, `GET ` → 403 (Review Focus 3).
    - The clock advances past expiry with no block mined → S's submit to T1 is refused, and its call to T1 is 403 (Review Focus 1).
    - After revoke → refused.
    - chainWrite false → the T1 write is refused, the T1 call is allowed.
    - A (member) is unaffected: it can write and call T3.
    - **Old chain:** a chain set up with `test/ChainAccess.v2.json` → S's submit gives 403 `S is not a writer on this chain`, as today, and A's `POST call` works through `canRead`.
- [ ] Step 2: FAIL. Step 3: implement.
  - **Submit:** a writer goes through as today. Otherwise call `acl.canCall` on the first tx. If it's null, or sessions are off, answer 403 as today. Else refuse per tx in the existing `refusals` map, and apply the rest.
  - **Call:** run `readAs(signer, to, data)` after `canCall(signer, to, false, at)`, falling back to `canRead` when it's null.
- [ ] Step 4: `cd packages/node && bun test` PASS. Step 5: Commit `feat(node): sessions gate submit and call per contract (t-151)`.

### Task 3: Workspace — identity, `me` keys, sessions

**Files:**
- Modify: `packages/workspace/src/workspace.ts`, `index.ts` (re-export `sessions.ts` from `@evmb/node`; export the new types)
- Test: `packages/workspace/test/identity.test.ts` (pattern of the existing cloud tests with an in-process `ChainHost`)

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
```ts
type KeyView = { key: Address; algorithm: string; name: string; signingUrl: string; addedAt: number }
type IdentityView = { keyGroup: Address; profile: Address; sessions: Address; on: boolean; keys: KeyView[] }  // on = ChainAccess.sessions() == sessions
type SessionView = { key: Address; siteHash: Hex; expiry: number; chainWrite: boolean; grants: { target: Address; name?: string; read: boolean; write: boolean }[]; approvedBy: Address; approvedAt: number; revoked: boolean }
Workspace.identity(id): Promise<IdentityView | null>           // null when the aliases aren't there
Workspace.setupIdentity(id, deviceName: string): Promise<IdentityView>   // resumes a half-done setup
Workspace.addKey(id, raw: string, name: string): Promise<void>  // raw: address or 0x04 public key (contacts.keyAddress)
Workspace.removeKey(id, key: Address): Promise<void>
Workspace.sessions(id): Promise<SessionView[]>
Workspace.approveSession(id, a: { key: Address; origin: string; expiry: number; chainWrite: boolean; grants: { target: Address; read: boolean; write: boolean }[] }): Promise<void>
Workspace.revokeSession(id, key: Address): Promise<void>
Workspace.nodeUrl(id): string                                  // the node URL a site should talk to
```
- [ ] Step 1: Tests:
  - `identity()` is null on a fresh cloud chain; `setupIdentity` → `on` true, keys = [this key with the device name], and Aliases has `me`/`profile`/`sessions`.
  - Calling `setupIdentity` again is a no-op. A setup interrupted after the KeyGroup deploy resumes without deploying a second KeyGroup.
  - A local chain throws `Identity needs a cloud chain.`
  - `addKey(B)` → in `keys`, and B can write to the chain; `removeKey(B)` → B can't write.
  - `approveSession` then `sessions()` → its fields, with `name` filled from Aliases; `siteHash` equals `siteHash(origin, key)`; `revokeSession` → `revoked`.
  - `approveSession` for a key that has another site's session rejects with `key belongs to another site`.
- [ ] Step 2: FAIL. Step 3: implement on the existing cloud tx path (`install` for the three deploys with their built-in recipes; the grant/revoke tx pattern for the calls); one passphrase prompt per action through the key store's cached signer. Step 4: `cd packages/workspace && bun test` PASS. Step 5: Commit `feat(workspace): identity, me keys and sessions (t-151)`.

### Task 4: App — Set up identity, your keys, Sessions card; the Open key–value store

**Files:**
- Create: `packages/app/src/identity/{IdentityCard.tsx,SessionsCard.tsx,view.ts}`, `packages/app/test/identity.test.tsx`, `examples/market/OpenKeyValueStore.routes.json` (the `.sol` comes from Task 1)
- Modify: `packages/app/src/contracts/ContractsPage.tsx` or the chain detail that hosts cards (place both cards on the chain detail, after Who has access), `packages/app/src/contacts/*` (the You page shows the chain's `me` keys with Add key / Remove), `examples/market/index.json`, `examples/market/README.md`, `packages/solc/test/kv.test.ts` (compile the new entry too)

**Interfaces:**
- Consumes: Task 3.
- Produces: `approvedSites(): string[]` / `rememberSite(origin)` in `identity/view.ts` (localStorage `evmb-app-sites`, try/catch on read and write); `siteFor(s: SessionView, sites: string[]): string | undefined` (the origin whose `siteHash(origin, s.key)` matches).

- [ ] Step 1: Tests (render tests in the app's existing style):
  - **IdentityCard:** with no identity, the admin sees `Set up identity` and a non-admin sees it disabled with a reason; with identity on, it shows `Identity set up` and the key count. A local chain shows `Identity needs a cloud chain.`
  - **SessionsCard:** `No sessions yet`; a session row shows the site from `siteFor`, else `unknown site`; it shows the short key, the grants with contract names, expiry or `expired`, and `Revoke`.
  - `siteFor` matches on `siteHash`.
  - **You page:** lists the `me` keys of the selected chain, with `Add key` and `Remove`.
  - The `OpenKeyValueStore` routes file's `functions` match the compiled ABI (the kv test pattern), and the contract has no `writers`.
- [ ] Step 2: FAIL. Step 3: implement (house style; copy is the builder's, recorded in the report). Step 4: run each app test file alone, then `packages/solc` tests; PASS. Step 5: Commit `feat(app): identity, your keys and sessions on a chain (t-151)`.

### Task 5: App — the approval page

**Files:**
- Create: `packages/app/src/identity/{ApprovePage.tsx,approve.ts}`, `packages/app/test/approve.test.tsx`
- Modify: `packages/app/src/App.tsx` (render `ApprovePage` alone when `location.search` has `approve`), `packages/app/src/main.tsx` if needed

**Interfaces:**
- Consumes: Tasks 2–4 (`parseSessionRequest`, `abiHash`, `MAX_SESSION_S`, `Workspace.approveSession`, `install`, the market loader, `rememberSite`).
- Produces: pure `approve.ts`:
```ts
type Inbox = { origin?: string; request?: SessionRequest; seen: Set<string> }
export function receive(box: Inbox, ev: { source: unknown; origin: string; data: unknown }, opener: unknown): Inbox   // ignores non-opener, malformed, repeated id; a second distinct request after the first is ignored too
export function durations(ttl: number): { label: string; seconds: number; default: boolean }[]  // 1 hour, 1 day, 7 days, 30 days
export function candidates(want: SessionRequest['want'], contracts: ContractView[], abiOf: (c: ContractView) => Abi | undefined): ContractView[]
export function reply(box: Inbox, r: Omit<SessionReply, 'type' | 'v' | 'id'>): { message: SessionReply; targetOrigin: string }
export function refusal(box: Inbox, reason: string): { message: SessionRefused; targetOrigin: string }
```
- [ ] Step 1: Tests:
  - `receive` ignores an event whose `source` isn't the opener, malformed data, and a repeated `id` (Review Focus 4); it records `ev.origin`.
  - `reply` and `refusal` target the recorded origin, never `'*'`.
  - `durations(3600)` defaults to 1 hour, `durations(2*86400)` to 7 days, and `durations(90*86400)` to 30 days.
  - `candidates` keeps only contracts whose ABI hash matches.
  - **Render:**
    - waiting: `Waiting for a request…`;
    - with a request: the origin, short key, want name and ttl, the chain picker (only chains with identity on), a contract choice or `Deploy a new <market name>` when `want.market` is in the index, read/write checkboxes, `chain-write` checked, durations, `Approve` and `Refuse`;
    - when the key is already a chain member: a warning;
    - when `approveSession` rejects `key belongs to another site`: that reason shows inline and no success reply is posted (Review Focus 5).
- [ ] Step 2: FAIL. Step 3: implement.
  - Post `evmb:ready` on mount.
  - On Approve: deploy if chosen (the Deploy page's build + `install`), then `approveSession`, then `rememberSite`, then post the reply and `window.close()`.
  - Refuse, or `beforeunload`, posts a refusal.
- [ ] Step 4: run each touched app test file alone; `bun run --cwd packages/app build` succeeds. Step 5: Commit `feat(app): approve a site's session request (t-151)`.

### Task 6: welive.here test page

**Files:**
- Create: `examples/welive/{index.html,main.ts,serve.ts,README.md}`, `examples/welive/main.test.ts`

**Interfaces:**
- Consumes: `@evmb/node` (`NodeClient`, `signRequest`, `abiHash`, the message types), the compiled `OpenKeyValueStore` ABI.

- [ ] Step 1: Tests (`main.test.ts`, pure parts only):
  - `buildRequest(key, abi, ttl)` gives a valid `parseSessionRequest` result with `want.name 'OpenKeyValueStore'`, `want.market 'open-kv'` and the ABI's `abiHash`;
  - `acceptReply(pendingId, ev, appOrigin)` takes a reply only from `appOrigin` with the pending id.
- [ ] Step 2: FAIL. Step 3: implement.
  - `main.ts`:
    - the key comes from `localStorage` (`welive-key`; generated with viem's `generatePrivateKey` on first load);
    - `Connect` (a click) opens `${MYCHAIN_URL}?approve`, waits for `evmb:ready`, then posts the request with `targetOrigin = new URL(MYCHAIN_URL).origin`;
    - the reply is stored;
    - `Set` sends a signed `submit` of `set(key, value)` from the session key, with the nonce from `GET nonce`;
    - `Get` uses `NodeClient.call`;
    - refusals show as the worker words them;
    - `Forget` clears the stored session.
  - `serve.ts`: `Bun.build` of `main.ts`, then serve the folder on port 5180. `MYCHAIN_URL` comes from the env, default `http://localhost:5173/`.
- [ ] Step 4: `bun test examples/welive` PASS; `bun examples/welive/serve.ts` builds and serves. Check with `curl -s localhost:5180 | head -1`, then stop it.
- [ ] Step 5: Commit `feat(examples): welive.here test page for sessions (t-151)`.

### Task 7: Docs, ADR, risks, board

- [ ] Step 1:
  - **ADR:** a new entry in `docs/adr/decisions.md`, after ADR-0026's numbering, that amends "the chain ACL checks the submitting key only". For a non-member signer with sessions on, the worker checks each tx's target and refuses creations, and `POST call` reads one contract.
  - **READMEs:**
    - `packages/contracts` (KeyGroup, Profile, Session, `canCall`);
    - `packages/node` (the gate, `POST call` and its responses, `sessions.ts`);
    - `packages/workspace` (the new methods);
    - `packages/app` (Set up identity, your keys, Sessions card, the approval page and its messages);
    - `examples/market` (`open-kv`);
    - `examples/welive`.
- [ ] Step 2:
  - **Risks:** add to `docs/risks/risks.md`, using the next free numbers:
    - the gate decodes txs for session signers, so a bug opens the chain;
    - expiry is the worker's clock, not chain time;
    - `siteHash` is guessable;
    - popups get blocked unless opened from a click;
    - a session key that's also a member is just a member.
  - **Board:** add to `docs/board/board.md` a t-151 child card for Sessions slice 1, in Doing, with an unticked browser check (the spec's five steps, run with `make dev-services` and `make dev` by Aaron).
  - **Regenerate** the board and risks cards with `node_modules/.bin/agile card|badge docs/board/board.md docs/board` and `node_modules/.bin/risk-register card|badge docs/risks/risks.md docs/risks`.
  - **`docs/identity.md`:** update the status line to name slice 1 as built.
- [ ] Step 3: Commit `docs: sessions slice 1 — ADR, READMEs, risks, board (t-151)`.
