# Indexer routes — design

Date: 2026-11-27 · Card: t-151 (next step) · Status: draft for approval

## Intent

Serve any contract's data over HTTP, generally — not a solution hard-coded for one contract. Each contract on a
chain gets **routes** defined by a **mapping** that is designed alongside the contract and recorded on the chain at
deploy. The server answers a route by running the mapped read function on the chain's latest state, subject to the
chain's access rules. KeyValueStore is the case study: `values/:key` → `get(key)` returns the latest value for a key.

This follows the standing direction: contracts are the tables; data and access logic live in contracts; indexers
serve HTTP routes with as little worker or app bookkeeping as possible.

## Goals

- A per-chain **`Routes`** contract holding one mapping per contract name, found through the chain's `Aliases` under
  the name `routes`.
- A mapping format: route paths → read functions, with the ABI entries they need.
- A worker route `GET /chains/<chain>/c/<name>/<path>` that serves a mapping (signed request, chain read access).
- The same mapping served in the browser against a local chain, so routes can be tried before deploy.
- App: a Routes file next to a contract's source (editor, marketplace entry), a **Routes** tab on the contract page
  (URLs, Try it, Save routes), mappings copied at cloud deploy.

## Non-goals

- History or event-derived tables (the chain already has history; Aaron: "I don't know if we need the history").
- Aggregation across chains or across contracts (later; this step is one route → one read call).
- Unauthenticated/public routes (every route needs a signed request from a chain reader, as every read today).
- Per-contract read rules (the `Alias.access` field exists; this step uses the chain's `ChainAccess` only).
- Writes over routes.

## Anti-goals

- Anything specific to KeyValueStore in the worker or the mapping format.
- Worker or app bookkeeping that duplicates the chain: the mapping lives only in the `Routes` contract.
- A route answering from stale or cached data: every answer is a read call on the head state.

## Constraints

- No change to chain creation: the worker's `checkSetup` (exactly two setup creation txs: ChainAccess, Aliases) and
  the deployed `Aliases` contract stay as they are. Existing deployed chains get routes without migration.
- `Aliases` names are `[a-z0-9-]`, 1–32 chars, `access-controls` built in. `routes` becomes a name the app
  reserves (its `validName` refuses it for contracts) — the chain itself doesn't enforce it.
- Contract creation needs Deploy permission (admin + deployers); `Routes.set` is admin only (as `Aliases.register`).
- Worker request size limits stay (`MAX_BODY_BYTES` 64 KiB for GETs is irrelevant; mapping size is bounded by
  gas and a client-side cap, below).

## Approaches

- **A. A separate `Routes` registry contract, registered as the alias `routes` (chosen).** Deployed by the app the
  first time a chain needs routes; no setup or migration change; mappings change independently of installs.
- **B. A new `routes` field on `Aliases`.** Tidy, but a new version of a contract already deployed on cloud chains —
  they'd need migrating or never get routes.
- **C. Packed into `Alias.params`.** No contract change, but overloads the constructor-args field and changing a
  mapping means re-registering the name.

Where the mapping comes from (decided earlier): **recorded on the chain at install/deploy** (Aaron: "design the
indexer alongside the smart contract"), not compiled on the server from the recipe and not sent per request.

## Design

### `Routes.sol` (`packages/contracts`)

```solidity
constructor(address access_)                       // the chain's ChainAccess (admin check as Aliases)
function set(string name, string mapping) external onlyAdmin   // empty mapping = remove
function get(string name) external view returns (string)       // "" when unset
function names() external view returns (string[])
event Set(string name)
```

### Mapping format (JSON text)

```json
{ "version": 1,
  "functions": [ { "type": "function", "name": "get", "stateMutability": "view",
                   "inputs": [{ "name": "key", "type": "string" }], "outputs": [{ "name": "", "type": "string" }] } ],
  "routes": [ { "path": "values/:key", "fn": "get" }, { "path": "keys", "fn": "keys" } ] }
```

- `functions`: ABI entries, `view`/`pure` only.
- `routes[].path`: `/`-separated segments of `[A-Za-z0-9_-]+` or `:param`; `fn` names an entry in `functions`
  (overloads: the first whose input names cover the route's params).
- A `:param` fills the input of that name; remaining inputs come from the query string by name; a missing input →
  400. Values are parsed by ABI type as `AbiForm` does (big integers exact, `bool` as `true`/`false`, arrays/tuples as
  JSON).
- **Default mapping** (generated when none is authored): every view/pure function becomes `path = <fn name>`, all
  inputs from the query string.
- Validation (`parseMapping`, shared by app and worker): version 1, ≤ 64 routes, ≤ 8 KiB text (my call: one
  `Routes.set` must fit one transaction — 8 KiB is ~256 storage slots, ~6M gas; saves use a 10M gas limit, as
  installs do; webevm/revm runs without a block gas limit), unique paths, every
  `fn` present, every `:param` an input of it. Invalid → refused at Save and served as 500 `bad mapping`.

### Serving (`packages/node`)

`GET /chains/<chain>/c/<name>/<path…>?<query>`:
1. Authenticate as every route; require `canRead` (403 otherwise).
2. Find `routes` and `<name>` in the chain's Aliases (404 `no such contract` / `no routes`), read the mapping from
   `Routes.get(name)` (404 `no routes` when empty), parse it.
3. Match the path (404 `no such route`), build args (400 `bad <param>: <reason>`), run the read call on the head
   state **as the signer** (`from` = the authenticated caller, so views that use `msg.sender` answer for the
   caller, and the browser and worker agree — my call; the worker gains a public read method taking `from`), return `200 { "result": <decoded> }` — bigints as decimal strings, bytes as hex,
   structs as objects keyed by output names (positional when unnamed), multiple outputs as an object or array.
4. A revert → 422 `{ "error": "<reason>" }`.

The shared parts (`parseMapping`, `defaultMapping`, `matchRoute`, `encodeArgs`, `toJson`) live in one module used by
both the worker and the app (`@evmb/workspace`, or a small new package if the worker can't depend on workspace).

### Workspace (`@evmb/workspace`)

- `routes(id, name)`: the mapping (parsed) or `undefined`.
- `saveRoutes(id, name, mapping)`: on first use deploys `Routes` (with the chain's ChainAccess) and registers it as
  `routes` in Aliases (recipe `builtin:routes;sha256=<bytecode>`), then `Routes.set`. Admin only (`admin only`),
  local and cloud, on the chain's queue/lock like `install`.
- `serveRoute(id, name, path, query)`: the same answer the worker gives — local chains run it in the browser
  against the dump, called as me; cloud chains call the worker route (signed).
- **Cloud deploy (my call).** A local `Routes` contract is bound to the local ChainAccess, which is dead on the cloud
  chain (deploy sends the dump, then a fresh ChainAccess + Aliases). So the name copy **skips `routes`**; after the
  names, if the local chain had a `routes` registry, deploy creates a fresh `Routes` on the cloud chain (cloud
  ChainAccess), registers it as `routes`, and replays every local mapping with `set`. It is part of the existing
  name copy: a failure is `names not copied: …`, and `Retry copying names` reruns it, skipping mappings already
  equal on the cloud chain.

### App (`@evmb/app`)

- Editor and drafts: a second tab `Routes` beside the source, starting from the default mapping of the last compile;
  validated live; saved in the draft. Marketplace entries may carry `routes: "<file>.routes.json"`; the example
  market gets `KeyValueStore.routes.json` with `values/:key` and `keys`.
- Install / Deploy from the studio saves the draft's or entry's mapping (else the default) right after the install.
- Contract page: a **Routes** tab — each route as `GET /c/<name>/<path>` with inputs for its params, `Try it` showing
  the JSON or the error, the full URL with `Copy`; `Save routes` (admin) with a JSON editor for the mapping;
  `No routes yet` with `Use default routes` when the chain has none for it.

## Risks

- A contract name `routes` registered by hand would shadow the registry (the app reserves it; the chain doesn't).
- Mappings are admin-written JSON; a bad one makes that contract's routes fail (validated at Save; served as 500).
- Routes expose every mapped read to every chain reader — the same as reading the chain today, but easier.
- Heavy view functions (e.g. `keys()` over thousands of keys) run per request with no cache.

## Verifying

Unit tests for the mapping module (parse, default, match, args, JSON); `Routes.sol` tests; worker route tests on a
chain with KeyValueStore (200, 400, 403, 404s, 422); workspace local/cloud save + serve; app render tests; a browser
check: install KeyValueStore locally, set a key twice, `Try it` on `values/:key` returns the second value; deploy the
chain; the same route answers from the cloud.

## Left to the builder

Exact error copy beyond the codes above, the Routes tab layout (no prototype screen), whether the mapping module is a
new package, and the JSON editor (a CodeMirror JSON mode or a plain textarea).
