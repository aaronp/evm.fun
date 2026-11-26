# Indexers — design

Date: 2026-11-27 · Card: t-151 (next step) · Status: draft for approval

## Intent

Serve any contract's data over HTTP, generally — not a solution hard-coded for one contract. An **indexer** is its
own contract on a chain: it holds **route mappings** (paths → read functions of contracts on that chain), its own
**editors** (who may change the routes) and its own **callers** (who may use them). The server answers a route by
running the mapped read function on the chain's latest state for a caller the indexer allows. KeyValueStore is the
case study: `values/:key` → `kv.get(key)` returns the latest value for a key.

Aaron's calls: the mapping is designed alongside the contract and recorded on the chain; an indexer's access is set
**separately from the chain's** ("these are separate things"); routes can be updated, replaced and added to; and
**the indexer's caller list is enough** — a caller need not be able to read the chain. An indexer is a narrow
window: its editors decide what it exposes.

This follows the standing direction: contracts are the tables; data and access logic live in contracts; indexers
serve HTTP routes with as little worker or app bookkeeping as possible.

## Goals

- `Indexer.sol`: a built-in contract with route mappings per contract name, an admin, editors and callers.
- A mapping format: route paths → read functions, with the ABI entries they need; a default generated from an ABI.
- A worker route `GET /chains/<chain>/i/<indexer>/<contract>/<path>` served for the indexer's callers.
- The same routes served in the browser against a local chain, so they can be tried before deploy.
- App: Indexer as a built-in on the Deploy page; an indexer's contract page with Routes (per contract, Try it),
  Who can edit, Who can call; a Routes file beside a contract's source (editor, marketplace entry) used as the
  default when the contract is added to an indexer.

## Non-goals

- History or event-derived tables (the chain already has history; Aaron: "I don't know if we need the history").
- Aggregation across chains, or one route reading several contracts (later; one route → one read call).
- Unauthenticated/public routes: every call is a signed request from an address on the caller list.
- Writes over routes.

## Anti-goals

- Anything specific to KeyValueStore in the worker, the contract or the mapping format.
- Worker or app bookkeeping that duplicates the chain: mappings and both access lists live only in the indexer.
- A route answering from stale or cached data: every answer is a read call on the head state.
- A route that can change state: the server only ever runs `eth_call`.

## Constraints

- No change to chain creation (`checkSetup`, the deployed `Aliases`, `ChainAccess`). Existing deployed chains get
  indexers by installing one, like any contract.
- An indexer is installed like any contract: creating it needs the chain's Deploy permission, and naming it is
  `Aliases.register` (admin). Sending any transaction — including an editor's route change — still needs the chain's
  Write permission (the worker refuses submits otherwise). **Calling** routes needs only the indexer's caller list.
- An indexer holds addresses, not a reference to `ChainAccess`, so it moves to the cloud with the chain's dump at
  deploy unchanged; its name is copied with the other names.

## Approaches

- **A. Routes as a registry contract per chain, under the chain's ACL** (first draft). Simple, but ties route
  access to chain access, and the registry bound to the local ChainAccess needed replaying at deploy.
- **B. Indexers as their own contracts with their own access lists (chosen).** Several per chain, each with its own
  routes, editors and callers; separate from chain access (Aaron's call); nothing to replay at deploy.
- **C. Mapping stored in `Alias.params` or a new `Aliases` field.** Ties routes to the contract's name entry,
  can't have several sets of routes, and B/C-style `Aliases` changes need migrating deployed chains.

## Design

### `Indexer.sol` (`packages/contracts`, built-in id `indexer`)

```solidity
constructor()                                        // admin = msg.sender
address public admin
function setAdmin(address a) external onlyAdmin
function setEditor(address a, bool on) external onlyAdmin
function setCaller(address a, bool on) external onlyAdmin
function editors() external view returns (address[])
function callers() external view returns (address[])
function canEdit(address a) public view returns (bool)   // admin or editor
function canCall(address a) public view returns (bool)   // admin, editor or caller
function set(string contractName, string mapping) external   // canEdit(msg.sender); "" removes
function get(string contractName) external view returns (string)
function names() external view returns (string[])
event Routes(string contractName)
event Access(address indexed who, string role, bool on)
```

Reverts: `admin only`, `editors only`. Names are the chain's Aliases names (`[a-z0-9-]`, 1–32).

### Mapping format (JSON text, one per contract in an indexer)

```json
{ "version": 1,
  "functions": [ { "type": "function", "name": "get", "stateMutability": "view",
                   "inputs": [{ "name": "key", "type": "string" }], "outputs": [{ "name": "", "type": "string" }] } ],
  "routes": [ { "path": "values/:key", "fn": "get" }, { "path": "keys", "fn": "keys" } ] }
```

- `functions`: ABI entries, `view`/`pure` only.
- `routes[].path`: `/`-separated segments of `[A-Za-z0-9_-]+` or `:param`; `fn` names an entry in `functions`
  (overloads: the first whose input names cover the route's params).
- A `:param` fills the input of that name; other inputs come from the query string by name; a missing input → 400.
  Values parse by ABI type as `AbiForm` does (big integers exact, `bool` as `true`/`false`, arrays/tuples as JSON).
- **Default mapping** from an ABI: every view/pure function → `path = <fn name>`, inputs from the query string.
- Validation (`parseMapping`, shared by app and worker): version 1, ≤ 64 routes, ≤ 8 KiB text (one `set` must fit
  one transaction: ~256 storage slots, ~6M gas; saves use a 10M gas limit as installs do), unique paths, every `fn`
  present, every `:param` an input of it. Invalid → refused at save; served as 500 `bad mapping`.

### Serving (`packages/node`)

`GET /chains/<chain>/i/<indexer>/<contract>/<path…>?<query>`:
1. Authenticate the signed request as every route does. **No chain `canRead` check** for this route.
2. Resolve `<indexer>` and `<contract>` through the chain's Aliases (404 `no such indexer` / `no such contract`);
   require `Indexer.canCall(signer)` (403 `not a caller of <indexer>`).
3. Read `Indexer.get(<contract>)` (404 `no routes for <contract>`), parse, match the path (404 `no such route`),
   build args (400 `bad <param>: <reason>`).
4. Run the read call on the head state **as the signer** (`from` = the caller; a new public read method on
   `ChainService` taking `from`), return `200 { "result": <decoded> }` — bigints as decimal strings, bytes as hex,
   structs as objects keyed by output names (positional when unnamed), several outputs as an object or array.
5. A revert → 422 `{ "error": "<reason>" }`.

The shared module (`parseMapping`, `defaultMapping`, `matchRoute`, `encodeArgs`, `toJson`) is used by the worker and
the app — in `@evmb/workspace` if the worker can depend on it, else a small new package.

### Workspace (`@evmb/workspace`)

- Indexer is a built-in (`builtin:indexer;sha256=<bytecode>`); installing one uses the existing `install`.
- `indexer(id, name)`: `{ admin, editors, callers, mappings: Record<contract, Mapping> }` (a read; local or cloud).
- `setRoutes(id, indexer, contract, mapping | undefined)`, `setIndexerRole(id, indexer, address, 'editor' |
  'caller', on)`, on the chain's queue/lock like other writes. Refusals before signing: `editors only`,
  `admin only`, bad mapping copy.
- `callRoute(id, indexer, contract, path, query)`: the same answer the worker gives — local chains run it in the
  browser against the dump (called as me, caller list checked), cloud chains call the worker route (signed).

### App (`@evmb/app`)

- Deploy page: **Indexer** as a built-in (type `Indexer`, desc "Serves contracts' data over HTTP routes, to the
  people you choose.").
- An indexer's contract page:
  - **Routes**: one card per contract it maps — each route as `GET …/i/<indexer>/<contract>/<path>` with inputs for
    its params, `Try it` (shows the JSON or the error), the full URL with `Copy`; `Edit routes` (JSON editor,
    validated live) and `Remove`. `Add contract`: pick a contract on the chain; its mapping starts from its Routes
    file when it has one (draft or marketplace entry), else the default from its ABI.
  - **Who can edit** and **Who can call**: address/contact lists like Who has access (Contacts picker), admin only.
- Editor and drafts: a `Routes` tab beside the source, starting from the default of the last compile, saved in the
  draft. Marketplace entries may carry `routes: "<file>.routes.json"`; the example market gets
  `KeyValueStore.routes.json` with `values/:key` and `keys`.

## Risks

- An indexer exposes whatever its editors map to its callers, including people who can't read the chain — by
  design. Editors should be trusted like readers of everything the contracts hold.
- Heavy view functions (e.g. `keys()` over thousands of keys) run per request with no cache.
- Editors need chain Write permission to save routes (any transaction does); the indexer can't relax that.
- A bad mapping makes that contract's routes fail (validated at save; served as 500).

## Verifying

Unit tests for the mapping module; `Indexer.sol` tests (roles, reverts, set/get); worker route tests on a chain with
KeyValueStore and an indexer: a caller who is **not** a chain reader gets 200; a non-caller 403; 400/404/422; the
read runs as the caller. Workspace local/cloud setRoutes + callRoute; app render tests. Browser check: install
KeyValueStore and an Indexer locally, add `kv` with its Routes file, set a key twice, `Try it` on `values/:key`
returns the second value; add a contact as a caller; deploy the chain; the same route answers from the cloud for
that contact.

## Left to the builder

Exact error copy beyond the codes above, the indexer page layout (no prototype screen), whether the mapping module is
a new package, and the JSON editor (a CodeMirror JSON mode or a plain textarea).
