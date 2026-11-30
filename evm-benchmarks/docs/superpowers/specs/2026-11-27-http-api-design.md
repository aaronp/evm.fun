# HTTP APIs over contracts — design

Date: 2026-11-27 · Card: t-151 (next step) · Status: draft for approval

## Intent

Put REST/HTTP views on top of deployed smart contracts, generally — not a solution hard-coded for one contract.
An **API** is a contract on the chain that points at one **target** contract and holds a **route mapping** (paths →
the target's read functions) and its own access rules (who may call). The server answers a route by running the
mapped read function on the chain's latest state for a caller the API allows. KeyValueStore is the case study: an
API `kv-public` over `kv` with `values/:key` → `kv.get(key)` returns the latest value for a key.

Aaron's calls, in order:
- The mapping is designed alongside the contract and recorded on the chain (not compiled on the server, not sent
  per request).
- An API's access is set **separately from the chain's**; routes can be updated, replaced and added to.
- **The API's caller list is enough**: a caller need not be able to read the chain. An API is a narrow window.
- It's an **API** (REST/HTTP views over contracts), not an indexer: nothing is ingested or stored apart from the
  contract's own state.
- **One target contract per API**; a contract can have zero or more APIs (e.g. `kv-public`, `kv-admin`).
- The server depends only on a small **interface**, not on one special contract; `HttpApi.sol` is the built-in
  implementation, and any contract implementing the interface is an API.

This follows the standing direction: contracts are the tables; data and access logic live in contracts; HTTP
routes are served with as little worker or app bookkeeping as possible.

## Goals

- `IHttpApi`: the interface the server relies on.
- `HttpApi.sol`: the built-in implementation — target, routes, admin, editors, callers.
- A route mapping format and a default mapping generated from an ABI.
- A worker route `GET /chains/<chain>/api/<api>/<path>` served for the API's callers.
- The same routes served in the browser against a local chain, so they can be tried before deploy.
- App: "Add API" on a contract's page, an API's page (Routes with Try it, Who can edit, Who can call), and a Routes
  file beside a contract's source (editor, marketplace entry) used as an API's starting routes.

## Non-goals

- History or event-derived tables (Aaron: "I don't know if we need the history"; the chain has it).
- Aggregation across contracts or chains (one API → one target; one route → one read call).
- Unauthenticated/public routes: every call is a signed request; `canCall` decides.
- Writes over routes.

## Anti-goals

- Anything specific to KeyValueStore in the server, the interface or the mapping format.
- Anything Cloudflare-specific in the API logic: it is plain TypeScript in `packages/node` (router/service), run
  in-process in tests and in the browser for local chains; Cloudflare only hosts it.
- Server or app bookkeeping that duplicates the chain: target, mapping and access live only in the API contract.
- A route answering from stale or cached data, or able to change state (the server only runs `eth_call`).

## Constraints

- No change to chain creation (`checkSetup`, the deployed `Aliases`, `ChainAccess`). Existing deployed chains get
  APIs by installing one, like any contract.
- An API is installed like any contract: creating it needs the chain's Deploy permission and naming it is
  `Aliases.register` (chain admin). Any transaction — including an editor's route change — still needs the chain's
  Write permission (the worker refuses submits otherwise). **Calling** routes needs only `canCall`.
- An API holds addresses (target, roles), not a reference to `ChainAccess`, so it moves to the cloud with the
  chain's dump at deploy unchanged (contract addresses are kept); its name is copied with the other names.

## Approaches

- **A. One route registry per chain under the chain's ACL** (first draft). Ties route access to chain access; the
  registry bound to the local ChainAccess needed replaying at deploy.
- **B. Many-contract APIs with their own access** (second draft). Flexible, but URLs and pages carry a contract
  segment and an API holds several mappings.
- **C. One-target APIs behind an interface (chosen).** Simplest URLs and pages; access is the API's own; the server
  knows three functions, and custom access logic is just another contract.

## Design

### The interface (`packages/contracts/src/IHttpApi.sol`)

```solidity
interface IHttpApi {
  function target() external view returns (address);        // the contract the routes read
  function routes() external view returns (string memory);   // the mapping JSON
  function canCall(address caller) external view returns (bool);
}
```

### `HttpApi.sol` (built-in id `http-api`, type `API`)

```solidity
constructor(address target_, string memory routes_)   // admin = msg.sender
address public admin; address public target
function routes() external view returns (string memory)
function setRoutes(string calldata r) external        // canEdit(msg.sender)
function setAdmin(address a) external onlyAdmin
function setEditor(address a, bool on) external onlyAdmin
function setCaller(address a, bool on) external onlyAdmin
function editors() external view returns (address[] memory)
function callers() external view returns (address[] memory)
function canEdit(address a) public view returns (bool)   // admin or editor
function canCall(address a) public view returns (bool)   // admin, editor or caller
event RoutesSet(); event Access(address indexed who, string role, bool on)
```

Reverts: `admin only`, `editors only`. The target is fixed at creation (another target → another API).

### Mapping format (JSON text)

```json
{ "version": 1,
  "functions": [ { "type": "function", "name": "get", "stateMutability": "view",
                   "inputs": [{ "name": "key", "type": "string" }], "outputs": [{ "name": "", "type": "string" }] } ],
  "routes": [ { "path": "values/:key", "fn": "get" }, { "path": "keys", "fn": "keys" } ] }
```

- `functions`: ABI entries of the target, `view`/`pure` only.
- `routes[].path`: `/`-separated segments of `[A-Za-z0-9_-]+` or `:param`; `fn` names an entry in `functions`
  (overloads: the first whose input names cover the route's params).
- A `:param` fills the input of that name; other inputs come from the query string by name; a missing input → 400.
  Values parse by ABI type as `AbiForm` does (big integers exact, `bool` as `true`/`false`, arrays/tuples as JSON).
- **Default mapping** from an ABI: every view/pure function → `path = <fn name>`, inputs from the query string.
- Validation (`parseMapping`, shared by app and server): version 1, ≤ 64 routes, ≤ 8 KiB text (it must be written in
  one transaction: ~256 storage slots, ~6M gas; creation and `setRoutes` use a 10M gas limit, as installs do;
  webevm/revm runs without a block gas limit), unique paths, every `fn` present, every `:param` an input of it.
  Invalid → refused before signing; served as 500 `bad routes`.

### Serving (`packages/node`)

`GET /chains/<chain>/api/<api>/<path…>?<query>`:
1. Authenticate the signed request as every route does. **No chain `canRead` check** for this route.
2. Resolve `<api>` through the chain's Aliases (404 `no such API`); call `canCall(signer)` (403
   `not a caller of <api>`; a revert or missing function → 404 `<api> isn't an API`).
3. Read `target()` and `routes()`, parse (500 `bad routes`), match the path (404 `no such route`), build args
   (400 `bad <param>: <reason>`).
4. Run the read call on `target` at the head state **as the signer** (`from` = the caller; a new public read method
   on `ChainService` taking `from`), return `200 { "result": <decoded> }` — bigints as decimal strings, bytes as
   hex, structs as objects keyed by output names (positional when unnamed), several outputs as an object or array.
5. A revert → 422 `{ "error": "<reason>" }`.

The shared module (`parseMapping`, `defaultMapping`, `matchRoute`, `encodeArgs`, `toJson`, `serveApi(read, signer,
api, path, query)` over an abstract reader) is used by the worker and the app — in `@evmb/workspace` if the worker
can depend on it, else a small new package.

### Workspace (`@evmb/workspace`)

- HTTP API is a built-in (`builtin:http-api;sha256=<bytecode>`); `addApi(id, { name, target, routes })` installs it
  with the existing `install` path (constructor `(target, routes)`).
- `api(id, name)`: `{ target, routes, admin, editors, callers }` (a read; local or cloud).
- `setApiRoutes(id, name, routes)`, `setApiRole(id, name, address, 'editor' | 'caller', on)`, on the chain's
  queue/lock like other writes; refusals before signing: `editors only`, `admin only`, bad routes copy.
- `callApi(id, name, path, query)`: the same answer the worker gives — local chains run `serveApi` in the browser
  against the dump (as me), cloud chains call the worker route (signed).

### App (`@evmb/app`)

- A contract's page gets an **APIs** card: the APIs whose `target` is this contract (from the chain's contracts
  list), each linking to its page; `Add API` (admin): a name (default `<contract>-api`, `-2`… when taken) and
  routes starting from the contract's Routes file when it has one (draft or marketplace entry), else the default
  from its ABI.
- An API's page (its contract page, type `API`):
  - **Routes**: each route as `GET …/api/<api>/<path>` with inputs for its params, `Try it` (the JSON or the
    error), the full URL with `Copy`; `Edit routes` (JSON editor, validated live) for editors.
  - **Who can edit** and **Who can call**: address/contact lists like Who has access (Contacts picker), admin only.
- The Deploy page lists **HTTP API** as a built-in too (with a Contract picker for its target), for completeness.
- Editor and drafts: a `Routes` tab beside the source, starting from the default of the last compile, saved in the
  draft. Marketplace entries may carry `routes: "<file>.routes.json"`; the example market gets
  `KeyValueStore.routes.json` with `values/:key` and `keys`.

## Risks

- An API exposes whatever its editors map to its callers, including people who can't read the chain — by design.
  Editors should be trusted like readers of everything the target holds.
- A custom `IHttpApi` contract decides its own `canCall`; a buggy one can open its target's views to anyone who
  signs.
- Heavy view functions (e.g. `keys()` over thousands of keys) run per request with no cache.
- Editors need chain Write permission to save routes (any transaction does); an API can't relax that.

## Verifying

Unit tests for the mapping module and `serveApi`; `HttpApi.sol` tests (roles, reverts, routes); worker route tests on
a chain with KeyValueStore and `kv-public`: a caller who is **not** a chain reader gets 200; a non-caller 403;
400/404/422/500; the read runs as the caller; a custom contract implementing `IHttpApi` is served too. Workspace
local/cloud add/set/call; app render tests. Browser check: install KeyValueStore locally, `Add API`, set a key
twice, `Try it` on `values/:key` returns the second value; add a contact as a caller; deploy the chain; the same
route answers from the cloud for that contact.

## Left to the builder

Exact error copy beyond the codes above, the API page layout (no prototype screen), whether the mapping module is a
new package, and the JSON editor (a CodeMirror JSON mode or a plain textarea).
