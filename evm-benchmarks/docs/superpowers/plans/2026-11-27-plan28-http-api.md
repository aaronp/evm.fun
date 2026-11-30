# HTTP APIs over Contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** REST/HTTP views over deployed contracts: an `IHttpApi` contract per view (one target, a route mapping, its own callers), served by the chain worker and, for local chains, in the browser.

**Architecture:** `IHttpApi` + built-in `HttpApi.sol` in `@evmb/contracts`; a pure route module and `serveApi` over an abstract reader in `@evmb/node` (the worker can't depend on `@evmb/workspace`, which depends on node); a new worker route; workspace methods for local and cloud; app pages for APIs and a Routes tab in the editor.

**Tech Stack:** Solidity 0.8 (solc 0.8.38 via `packages/contracts/build.ts`), TypeScript, Bun test, viem, webevm/revm-wasm, React 18.

**Spec:** `docs/superpowers/specs/2026-11-27-http-api-design.md` (binding; read it).

## Global Constraints

- Interface (exact): `target() returns (address)`, `routes() returns (string)`, `canCall(address) returns (bool)`.
- `HttpApi` (exact): `constructor(address target_, string routes_)` (admin = msg.sender); `admin`, `target`, `routes()`, `setRoutes(string)` (canEdit), `setAdmin`, `setEditor(address,bool)`, `setCaller(address,bool)` (onlyAdmin), `editors()`, `callers()`, `canEdit` (admin or editor), `canCall` (admin, editor or caller); events `RoutesSet()`, `Access(address indexed who, string role, bool on)`; reverts `admin only`, `editors only`. Built-in id `http-api`, type `API`, recipe `builtin:http-api;sha256=<hex of creation bytecode>`.
- Route URL (exact): `GET /chains/<chain>/api/<api>/<path…>?<query>`; signed like every route; **no chain canRead check**.
- Responses (exact): `200 {"result": …}`; `403 not a caller of <api>`; `404 no such API` / `<api> isn't an API` / `no such route`; `400 bad <param>: <reason>`; `422 {"error": "<revert reason>"}`; `500 bad routes`.
- JSON: bigints as decimal strings, bytes as `0x` hex, structs as objects keyed by output names (positional array when unnamed), one output → that value, several → object by names (array when unnamed).
- Mapping: `{ "version": 1, "functions": [ABI view/pure entries], "routes": [{ "path", "fn" }] }`; ≤ 64 routes, ≤ 8 KiB text, unique paths, segments `[A-Za-z0-9_-]+` or `:param`, every `fn` in `functions`, every `:param` an input of it. Default mapping: every view/pure fn → `path = <fn name>`, inputs from the query.
- Args: `:param` by input name, others from the query by name; missing → 400; values parsed by ABI type exactly as the app's `AbiForm` parser (big integers exact; `bool` `true`/`false`; arrays/tuples as JSON).
- The read runs on the head state **as the caller** (`from` = signer); only `eth_call`, never a state change.
- Gas: `HttpApi` creation and `setRoutes` use a 10M gas limit.
- App copy (exact): `APIs`, `Add API`, `HTTP API`, `Routes`, `Try it`, `Copy`, `Edit routes`, `Save routes`, `Who can edit`, `Who can call`, `No APIs yet`; HTTP API desc `Serves a contract’s data over HTTP routes, to the people you choose.`; default API name `<contract>-api` (`-2`, `-3`… when taken).
- App tests run per file (`cd packages/app && bun test test/<file>`), never the whole suite at once. Don't start servers on 5173, 5174, 8080, 3025. Never print private keys.
- Commits: `git add` new files only, then `git commit --only -m "<msg>" -- <paths>`; message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git add .` / `git add -N .`. Never commit `design/`, `.env.*`, the root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`.

## Review Focus

1. A path segment that is URL-encoded (`values/hello%20world`, `values/caf%C3%A9`) → decoded before matching; the arg is `hello world` / `café` (Task 2 test).
2. A chain **reader** who is not on the API's callers → 403 `not a caller of <api>`; a caller who is **not** a chain reader → 200 (Task 3 test).
3. `<api>` naming an ordinary contract (e.g. `kv` itself) → 404 `<api> isn't an API`, not 500 (Task 3 test).
4. A `uint256` query value above 2^53 (`123456789012345678901234567890`) reaches the call exactly (Task 2 test).
5. Saving a mapping over 8 KiB or with a `:param` its fn lacks → refused before signing with the parse message; nothing sent (Task 4 test).

---

### Task 1: Contracts — IHttpApi and HttpApi

**Files:**
- Create: `packages/contracts/src/IHttpApi.sol`, `packages/contracts/src/HttpApi.sol`, `packages/contracts/httpapi.test.ts`
- Modify: `packages/contracts/build.ts` (if it lists sources), `packages/contracts/index.ts` (export `HttpApi`), regenerate `packages/contracts/artifacts/HttpApi.json`

**Interfaces — Produces:** `HttpApi: Contract` from `@evmb/contracts` (ABI + creation bytecode); `IHttpApi` ABI subset is HttpApi's `target`, `routes`, `canCall`.

- [ ] Step 1: Tests (pattern of `chainaccess.test.ts`): deploy `HttpApi(target, '{"version":1,…}')` as A → `target()`, `routes()`, `admin()==A`; `canCall`/`canEdit` true for A; B not; `setCaller(B,true)` → `canCall(B)` true, `canEdit(B)` false, `callers()==[B]`, `Access(B,"caller",true)` emitted; `setEditor(C,true)` → C can `setRoutes`, emits `RoutesSet`; B's `setRoutes` reverts `editors only`; B's `setCaller` reverts `admin only`; `setCaller(B,false)` removes B from `callers()`; `setAdmin(D)` moves admin.
- [ ] Step 2: FAIL. Step 3: implement; `bun build.ts` to regenerate artifacts. Step 4: `cd packages/contracts && bun test` PASS.
- [ ] Step 5: Commit `feat(contracts): IHttpApi and the built-in HttpApi (t-151)`.

### Task 2: Node — route mapping module and serveApi

**Files:**
- Create: `packages/node/src/api.ts`, `packages/node/test/api.test.ts`
- Modify: `packages/node/src/index.ts` (export it)

**Interfaces — Produces:**
```ts
export type ApiFunction = AbiFunction            // view/pure only
export type Mapping = { version: 1; functions: ApiFunction[]; routes: { path: string; fn: string }[] }
export const MAX_ROUTES = 64, MAX_ROUTES_BYTES = 8 * 1024
export function parseMapping(text: string): Mapping            // throws Error with a reason (shown verbatim)
export function defaultMapping(abi: Abi): Mapping
export function mappingText(m: Mapping): string                // JSON, 2-space indent
export function matchRoute(m: Mapping, path: string): { fn: ApiFunction; params: Record<string, string> } | undefined // decodes %XX segments
export function encodeArgs(fn: ApiFunction, params: Record<string, string>, query: URLSearchParams): unknown[] // throws ApiError(400, 'bad <param>: <reason>')
export function toJson(fn: ApiFunction, decoded: unknown): unknown
export class ApiError extends Error { constructor(readonly status: number, message: string) }
export type ApiReader = { call(to: Address, data: Hex, from: Address): Promise<Hex>; alias(name: string): Promise<Address | undefined> } // call throws {revert: reason} via ApiError(422)
export function serveApi(r: ApiReader, signer: Address, api: string, path: string, query: URLSearchParams): Promise<{ status: number; body: unknown }>
```
`serveApi` follows the spec's Serving steps 2–5 using `HttpApi`'s ABI for `target`/`routes`/`canCall` (a revert or empty return from `canCall` → 404 `<api> isn't an API`). Arg parsing must equal the app's `AbiForm` parser — move that parser into this module (export `parseAbiValue(type, text)`) and have `packages/app/src/studio/AbiForm.tsx` import it from `@evmb/node` (via `@evmb/workspace` re-export if the app doesn't depend on node), keeping the app's AbiForm tests green.

- [ ] Step 1: Tests: `parseMapping` accepts the spec's example; rejects version 2, 65 routes, 8193 bytes, duplicate path, unknown `fn`, `:param` not an input, a non-view fn, bad segment `a b` (each message asserted); `defaultMapping(KeyValueStore abi)` has `get`, `keys`, `writers` and no `set`; `matchRoute` for `values/:key` with `values/hello%20world` → `{key:'hello world'}` and `values/caf%C3%A9` → `café` (RF1); `encodeArgs` builds from path + query, missing → 400 `bad key: missing`, `uint256` `123456789012345678901234567890` exact (RF4), bad bool → 400; `toJson` for string, uint (string), bytes32, a named struct, unnamed multi-output; `serveApi` with a stub reader: 404 no such API, 404 isn't an API (canCall reverts), 403, 404 no such route, 422 with the revert reason, 500 bad routes, 200 `{result}` with `from` = signer passed to `call`.
- [ ] Step 2: FAIL. Step 3: implement (and move the AbiForm parser). Step 4: `cd packages/node && bun test test/api.test.ts`, the whole node suite, and `cd packages/app && bun test test/deploy.test.tsx` PASS.
- [ ] Step 5: Commit `feat(node): route mappings and serveApi (t-151)`.

### Task 3: Node — the worker route

**Files:**
- Modify: `packages/node/src/service.ts` (public `readAs(from: Address, to: Address, data: Hex): Promise<Hex>` on the head state; revert → throws with the reason), `packages/node/src/router.ts` (route `GET api/<api>/<path…>` → `serveApi` with a reader over the service and its Aliases; no `canRead`)
- Create: `packages/node/test/router-api.test.ts`

**Interfaces — Consumes:** Task 1 `HttpApi`, Task 2 `serveApi`, `ApiReader`. **Produces:** the URL in Global Constraints.

- [ ] Step 1: Tests (in-process chain as `router-onboarding.test.ts` does): a chain with KeyValueStore (compile `examples/market/KeyValueStore.sol` with `@evmb/solc`'s node compile, or a fixture artifact) registered `kv` and `HttpApi(kv, mapping with values/:key, keys, whoami?)` registered `kv-public`; set `colour` twice; a caller **not** a chain reader but on callers → 200 `{"result":"blue2"}` (RF2); a chain reader not on callers → 403 `not a caller of kv-public` (RF2); `api/kv/values/colour` → 404 `kv isn't an API` (RF3); `api/nope/x` → 404 `no such API`; `values` missing key → 400; `get` of an absent key reverting → 422 with its reason (use a mapping route onto a reverting view, e.g. a tiny fixture contract, if `get` doesn't revert); unsigned → 401. A view returning `msg.sender` (fixture) returns the caller's address.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: whole node suite PASS.
- [ ] Step 5: Commit `feat(node): serve HTTP APIs over contracts (t-151)`.

### Task 4: Workspace — APIs on local and cloud chains

**Files:**
- Modify: `packages/workspace/src/workspace.ts`, `packages/workspace/src/index.ts` (re-export the Task 2 module for the app), `packages/node/src/client.ts` (a signed `getApi(chainId, api, path, query)` returning `{status, body}`)
- Create: `packages/workspace/test/api.test.ts`

**Interfaces — Produces:**
```ts
type ApiView = { target: Address; routes: string; admin: Address; editors: Address[]; callers: Address[] }
addApi(id: string, a: { name: string; target: Address; routes: string }): Promise<ContractView> // parseMapping first; install(builtin http-api, args [target, routes], recipe builtin:http-api;sha256=…)
api(id: string, name: string): Promise<ApiView>
setApiRoutes(id: string, name: string, routes: string): Promise<void>      // refusals before signing: parse message; `editors only`
setApiRole(id: string, name: string, who: Address, role: 'editor' | 'caller', on: boolean): Promise<void> // `admin only`
callApi(id: string, name: string, path: string, query?: string): Promise<{ status: number; body: unknown }>
```
Local: reads and `serveApi` run against the stored dump (as me); writes apply a block and save the dump, on the chain's queue/lock as `write` does. Cloud: reads via the existing follower path, writes via `client.submit` + `mined`, `callApi` via `client.getApi`.

- [ ] Step 1: Tests (harness worker): local — install KeyValueStore (`kv`), `addApi({name:'kv-public', target, routes})`, `write` `set` twice, `callApi('kv-public','values/colour')` → 200 second value; `setApiRole(bob,'caller',true)` → `api()` lists bob; another key's workspace (bob) `callApi` → 200, carol → 403; RF5: `setApiRoutes` with 8193 bytes and with a bad `:param` reject with the parse message and send nothing (count submits/applied blocks); a non-editor's `setApiRoutes` → `editors only` before any prompt. Cloud — deploy the local chain; `callApi` on the cloud chain returns the same 200 for bob; `setApiRoutes` on cloud lands and `callApi` reflects it.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: workspace suite PASS; `cd packages/app && bun run build` still builds.
- [ ] Step 5: Commit `feat(workspace): HTTP APIs on local and cloud chains (t-151)`.

### Task 5: App — APIs on the contract page and the API page

**Files:**
- Create: `packages/app/src/apis/ApiPage.tsx`, `packages/app/src/apis/ApisCard.tsx`, `packages/app/src/apis/view.ts`, `packages/app/test/apis.test.tsx`
- Modify: `packages/app/src/contracts/ContractDetail.tsx` (APIs card for non-API contracts; an `API`-typed contract renders `ApiPage`), `packages/app/src/contracts/view.ts` (type `API` in `TYPES`, from the recipe `builtin:http-api`), `packages/app/src/studio/catalogue.ts` (built-in `http-api` item with the exact desc; `builtinContract('http-api')`), `packages/app/src/studio/DeployPage.tsx` (HTTP API's target as a picker of the chain's contracts, not a raw address), `packages/app/src/App.tsx`

**Interfaces — Consumes:** Task 4 methods; Task 2 `parseMapping`, `defaultMapping`, `matchRoute`, `mappingText` via `@evmb/workspace`; `resolveAbi` (studio/resolve.ts) for the target's ABI; contacts picker from `chains/AccessSection.tsx` / `contacts/access.ts`.
**Produces:** `view.ts` `apiName(contract, taken)` (`<contract>-api`, then `-2`…), `routeUrl(origin, chainId, api, path)`, `apisFor(target, contracts)` (contracts whose recipe is `builtin:http-api` and whose `api().target` equals it — read lazily per contract page).

- [ ] Step 1: Tests: `apiName('kv',['kv-api'])` = `kv-api-2`; `routeUrl` exact; an API page with a stub `ApiView` and mapping lists `GET …/api/kv-public/values/:key` and `keys` with `Try it` and `Copy`, a result JSON rendered as text (never HTML), `Edit routes` only for editors, `Who can edit` / `Who can call` with `Add` only for the admin; the APIs card shows `No APIs yet` and `Add API` for the chain admin; the Deploy page lists `HTTP API` with its desc.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS per file (re-run contract-page, deploy, contracts tests); `bun run build`.
- [ ] Step 5: Commit `feat(app): HTTP APIs — add, routes, try it, callers (t-151)`.

### Task 6: App — Routes files in the editor and the marketplace

**Files:**
- Create: `examples/market/KeyValueStore.routes.json`
- Modify: `examples/market/index.json` (`"routes": "KeyValueStore.routes.json"` on `kv`), `examples/market/README.md`, `packages/workspace/src/storage.ts` (`Draft.routes?: string`), `packages/app/src/studio/market.ts` (`MarketEntry.routes?`, `loadRoutes(url, e, f?)`), `packages/app/src/studio/EditorPage.tsx` (a `Routes` tab beside the source: starts from `defaultMapping` of the last compile, validated with `parseMapping`, saved in the draft), `packages/app/src/apis/*` (Add API starts from the draft's or entry's routes when the target's recipe points at one, else `defaultMapping` of its ABI), `packages/app/test/editor.test.tsx`, `packages/app/test/catalogue.test.ts`, `packages/app/test/apis.test.tsx`

`KeyValueStore.routes.json` routes: `values/:key` → `get`, `keys` → `keys`, `writers` → `writers`.

- [ ] Step 1: Tests: the example routes file passes `parseMapping` against KeyValueStore's compiled ABI (`packages/solc/test/kv.test.ts` style); `parseIndex` keeps `routes`; the editor shows a `Routes` tab with the default mapping text and a parse error inline for bad JSON; Add API's starting routes come from the entry's file for a market `kv` and from `defaultMapping` otherwise.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS per file; `bun run build`.
- [ ] Step 5: Commit `feat(app): routes files in the editor and the marketplace (t-151)`.

### Task 7: Docs, risks, board

- [ ] Step 1: READMEs: `packages/node/README.md` (the API route, responses, `IHttpApi`), `packages/workspace/README.md` (API methods), `packages/app/README.md` (Add API, the API page, Routes files), `examples/market/README.md` (`routes`).
- [ ] Step 2: Risks in `docs/risks/risks.md` (next free numbers): an API exposes whatever its editors map to its callers, beyond chain readers; a custom `IHttpApi` decides its own `canCall`; heavy views run per request with no cache; editors need chain Write to save routes. Board `docs/board/board.md`: a t-151 child card for HTTP APIs in Doing with an unticked browser check (install KeyValueStore locally, Add API, set a key twice, Try it on `values/:key` → second value, add a contact as caller, deploy, the same route answers from the cloud for that contact, curl the URL with a signed request is out of scope). Regenerate: `node_modules/.bin/agile card|badge docs/board/board.md docs/board`, `node_modules/.bin/risk-register card|badge docs/risks/risks.md docs/risks`.
- [ ] Step 3: Commit `docs: HTTP APIs — READMEs, risks, board (t-151)`.
