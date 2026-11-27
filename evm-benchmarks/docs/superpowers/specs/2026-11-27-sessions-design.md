# Sessions, slice 1: welive.here writes to your chain — design

Date: 2026-11-27 · Card: t-151 (next step) · Status: draft for approval
Background and the full model: [`docs/identity.md`](../../identity.md). This slice is approach **B** from there: one
thin path through the welive.here case study.

## Intent

Separate key management and signing from mychain.dev's chains. Your own keys stay on your devices; another site
makes its own key and asks you for a **session**. You approve it on mychain.dev with one of your own keys, and that
site can then read and write the one contract you granted it, and nothing else on your chain, until the session
expires or you revoke it.

This slice proves the riskiest parts end to end: the chain's own gate enforcing sessions per contract, and the
cross-site approval. It does it on a cloud chain with the least new structure.

## Goals

- **Your keys on chain.** A `KeyGroup` contract (`me`) holding your public keys with their metadata, and a `Profile`
  contract naming it. Set up once per chain from the app.
- **Sessions.** A `Session` contract: keys in `me` approve a session for another key, with an expiry, `chain-write`,
  and a **fixed** list of read/write grants per contract. Sessions can be revoked.
- **The gate.** The worker lets a session key:
  - submit transactions only to contracts its session grants write on;
  - read (call) only contracts its session grants read on.
  Everything else stays as today for chain members.
- **The approval.** mychain.dev opens an approval page in a popup. A site sends it a session request by
  `postMessage`; mychain.dev shows the site's real origin and what it wants. You pick or deploy the contract, set
  `chain-write` and the duration, and approve. The result is posted back.
- **welive.here.** A small local test page on its own origin. It makes a key, asks for a session for an
  OpenKeyValueStore, then sets and reads values with that key alone.
- **Manage sessions.** A chain's sessions are listed in the app (site, key, expiry, grants), with Revoke.

## Non-goals (later slices, all in `docs/identity.md`)

- `live` session ACLs, registry tags, Policies and rules, KeyGroups other than `me`, approval by non-`me` keys.
- Self-sessions for your own devices. Your devices stay chain members exactly as today.
- The redirect flow (open question 5), browser-local chains, and shared chains.
- Session HTTP API lookups (`sessions/:key`) and site-to-site checks of who you are.
- Algorithms other than secp256k1; signing URLs are stored, not used.
- Recovery from a lost device, beyond being able to add a second key to `me`.

## Anti-goals

- A session key reaching anything its grants don't name: another contract, the whole chain's state, blocks, or a
  contract deploy.
- A site being shown as someone else: the origin on the approval screen and in the session always comes from the
  browser, never from the request.
- An expired session still working because the chain hasn't mined a block since. Expiry is checked against the
  request's time, not the head block's timestamp.
- Breaking existing chains. A chain whose ChainAccess predates sessions behaves exactly as today.
- mychain.dev ever seeing welive.here's private key.

## Constraints

- secp256k1 only; the chain verifies requests and transactions as it does today (`packages/node/src/auth.ts`).
- The worker's split stays: the chain gate checks the **request signer** (ADR in `docs/adr/decisions.md`: "the chain
  ACL checks the submitting key only"). For a session signer the gate also checks each transaction's target. This is
  an amendment to that ADR and gets its own ADR entry.
- Local only for development: wrangler and the dev server run locally; no deploys. The welive.here page uses a port
  other than 5173, 5174 and 8080.
- Contracts follow the house style of `ChainAccess.sol` / `HttpApi.sol` (1-based index maps, short revert strings,
  events per change).

## Approaches (from `docs/identity.md`, Aaron chose B)

- **A. Contracts and the gate, mychain.dev only.** The whole model (tags, policies, live and fixed), but the
  cross-site story waits.
- **B. One thin path through welive.here (chosen).** `me` only, `fixed` only, the gate on a cloud chain, a popup
  approval and a test page. It tests the stress case and the riskiest change first.
- **C. A throwaway spike.** Two pages and a fake chain; quick, but skips the gate, where the risk is.

## Design

### Contracts (`packages/contracts`)

- **`KeyGroup`**: `Key { address key; string algorithm; string name; string signingUrl; uint64 addedAt }`.
  - The constructor takes the first key.
  - Members add and remove keys (`add`, `remove`, `keys()`, `isMember(address)`), but can't remove the last key.
  - Events per change.
- **`Profile`**: a `metadata` string (JSON, opaque to the chain) plus named key groups
  (`setGroup(name, address)`, `group(name)`, `groups()`).
  - The constructor takes the `me` group, and `me` can't be removed or repointed.
  - Only members of `me` change anything.
- **`Session`**: one session per key.
  - Each session holds
    `{ address key; bytes32 siteHash; uint64 expiry; bool chainWrite; Grant[] grants; address approvedBy; uint64 approvedAt; bool revoked }`,
    where `Grant { address target; bool read; bool write }`.
  - `approve(key, siteHash, expiry, chainWrite, grants)` is open to members of the Profile's `me` group only.
  - Re-approving an existing key is allowed only with the same `siteHash`, so a key belongs to one site (per-site keys
    are enforced).
  - `revoke(key)`, `get(key)`, `all()`.
  - `allows(key, target, write, now)`: live (not revoked, `now < expiry`) and a grant has the flag. For a write it
    also needs `chainWrite`.
  - `siteHash = keccak256(abi.encode(origin, key))`, where `origin` is the browser-reported origin string, e.g.
    `http://localhost:5180`.
- **`ChainAccess`, extended**:
  - `sessions()` / `setSessions(address)`, admin only, zero = off;
  - `canCall(address a, address target, bool write, uint64 now)`: true for members with the existing rule (admin and
    writers write, members and `readOpen` read), else `Session.allows(a, target, write, now)` when sessions are on.
  - The existing functions are unchanged, so old callers keep working.

### Contract ACLs vs the gate (Aaron's call)

Unify and simplify: **the gate owns per-contract read/write**. A contract's own ACL covers only what the gate can't:
contract-specific logic, which may reuse or build on this ACL work (later, a grant's `read/write` could become a set
of actions, e.g. `canTransferFrom`). A contract can ask `Session.allows(...)` itself when its own logic needs it, but
nothing in this slice needs that.

So the contract granted to welive.here has no writer list of its own:
- **`OpenKeyValueStore`** (`examples/market`, a new marketplace entry with a routes file) is KeyValueStore without
  `writers`, `addWriter`, `removeWriter` or `onlyWriter`. Who may write is left to the chain: members, and session
  keys granted write on it.
- **Claude's call:** a new entry rather than changing `KeyValueStore`, because plan 28's routes file, fixture and
  tests use its `writers`. Folding the two into one later is a small change.
- welive.here's request names `OpenKeyValueStore`.

### Worker (`packages/node`)

- **Submit.**
  - A signer that's a writer goes through as today.
  - Otherwise, when the chain's ChainAccess has `canCall`:
    - a creation is refused per tx (`can't deploy contracts on this chain`);
    - each other tx is admitted only if `canCall(signer, tx.to, true, now)`. Refused ones answer per tx, as `invalid`
      with a reason naming the contract.
  - Otherwise 403 as today.
  - `now` is the request's checked timestamp.
- **Call.** A new `POST /chains/<chain>/call { to, data }` runs `eth_call` as the signer when
  `canCall(signer, to, false, now)`. A revert gives 422, as on the API route. Members can use it too.
- **Other reads stay chain-wide and members-only.** `GET state`, `blocks`, `subscribe` and `nodes` keep `canRead`,
  so a session key gets 403 there.
- **Old chains.** A ChainAccess without `canCall` (an absent function, same test as `canDeploy`) means sessions are
  off: behaviour is exactly as today.
- **New chains.** New chains get the new ChainAccess in their setup block (`checkSetup` accepts it). Sessions stay off
  until the app runs **Set up identity**.

### Workspace and app (`packages/workspace`, `packages/app`)

- **Set up identity** (chain detail, for the admin on a cloud chain):
  1. deploy `KeyGroup` with this device's key named after the device;
  2. deploy `Profile(me = that group)` and `Session(profile)`;
  3. register the three in Aliases (`me`, `profile`, `sessions`);
  4. call `ChainAccess.setSessions`.

  It shows as done once Aliases has `sessions` and ChainAccess points at it.
- **Your keys.** The You page (plan 27) shows the `me` group's keys for the selected chain, with Add key (paste a
  public key or address, plus a name) and Remove.
  - **Claude's call:** sending `approve`, `revoke` or a deploy needs a chain writer (and deployer), since the gate
    checks the request signer. In this slice, Add key also makes the key a writer and deployer on ChainAccess, and
    Remove takes those roles away. Both are admin actions. The gate gets no second path for `me` keys; that comes
    with self-sessions later.
- **Approval page.** A route the app serves standalone (no nav), opened by a site as a popup.
  1. On load it posts `{ type: 'evmb:ready' }` to `window.opener`.
  2. It accepts one `evmb:session-request` message and records `event.origin` as the site.
  3. It shows: the site's origin, the key (short), what it asks for (name and ABI hash), and the requested ttl.
  4. You choose:
     - a chain where identity is set up;
     - an existing contract whose ABI hash matches, or deploy a new one (when the request names a marketplace entry
       such as `OpenKeyValueStore`);
     - read/write;
     - `chain-write` (default on);
     - the duration (default: the requested ttl, capped at 30 days).
  5. **Approve** signs and sends the txs (any deploy, then `approve`). **Refuse**, or closing the popup, sends a
     refusal.
- **Messages** (version 1):
  - request: `{ type: 'evmb:session-request', v: 1, id, key, want: { name, abiHash, market? }, ttl }`;
  - reply: `{ type: 'evmb:session', v: 1, id, node, chain, contract, expiry, chainWrite }` or
    `{ type: 'evmb:session-refused', v: 1, id, reason }`.
  - A reply is posted only to the recorded origin. A second request with the same `id` is ignored.
- **ABI hash**: `keccak256` of the contract's function signatures (`name(type,…)`), sorted and joined with `\n`. A
  helper is shared by the app and the test page. Claude's call.
- **Sessions on the chain page.** A Sessions card listing each session:
  - the site, shown by matching `siteHash` against origins this browser has approved, else "unknown site";
  - the key, expiry ("expired" when past), and grants with contract names from Aliases;
  - Revoke.

### welive.here test page (`examples/welive`)

A static page plus a small script, served locally on its own port (e.g. 5180) by a `bun` script.
1. It generates a secp256k1 key in its own `localStorage`.
2. **Connect** opens the mychain.dev approval page and sends the request (`want: OpenKeyValueStore`).
3. It stores the reply, then offers **Set** (key and value, a signed `submit` from the session key) and **Get**
   (`POST call`).
4. It shows refusals as the worker words them.

It imports request signing from `@evmb/node` through a bundle; nothing in it is used by the app.

## Risks

- **The gate now decodes transactions for session signers.** A bug there opens the chain to a session key. The tests
  must cover: a target not granted; a creation; a write on a read-only grant; an expired session; a revoked one;
  `chain-write` off; a member unaffected.
- **Expiry is wall-clock at the worker**, not chain time, so the chain's own history can't show when a session
  stopped working.
- **`siteHash` hides the site only from casual reading**: domains are guessable (`docs/identity.md`).
- **Popups get blocked** unless opened from a click; welive.here must open it from a click.
- **A session key that's also a writer** is just a writer: membership wins. The approval page warns if the key is
  already a member.

## Verifying

- Contract tests for KeyGroup, Profile and Session, and for ChainAccess `canCall` with sessions on and off.
- Worker tests for submit and call by a session key, covering every case under Risks, plus an old ChainAccess.
- App render tests for Set up identity, the approval page states and the Sessions card.
- A browser check:
  1. Create a cloud chain locally and set up identity.
  2. Open welive.here on its port and Connect.
  3. Approve deploying an OpenKeyValueStore, then Set a key twice and Get it, seeing the second value.
  4. Try a write to another contract from the page's console: refused.
  5. Revoke the session: Set is refused.

## Left to the builder

The exact layout and copy of the approval page, Set up identity and the Sessions card (house style, no prototype
exists for these). Ids and event names, gas limits, how the test page is bundled and served, and how the app finds
"origins this browser has approved".
