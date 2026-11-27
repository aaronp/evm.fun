# Example marketplace

A marketplace is an `index.json` and the `.sol` files it points at, served as static files (e.g. a GitHub repo's raw path). The app's Deploy a contract tab lists its entries beside the built-ins; paste the index URL into the Marketplace tab.

Try it: `bunx serve --cors examples/market`, then paste `http://localhost:3000/index.json` (the app, on localhost:5174, needs CORS headers).

```json
{ "contracts": [ { "id": "kv", "name": "Key–value store", "type": "Storage", "version": "v0.1",
  "roles": ["Writer"], "desc": "…", "source": "KeyValueStore.sol", "contract": "KeyValueStore",
  "routes": "KeyValueStore.routes.json" } ] }
```

- `id`, `name`, `source` are required; a missing one, or an `id` or `version` containing `#`, `;` or `@`, gives `bad marketplace index` shown in the Marketplace tab.
- `type` (default `Custom`) makes the filter chips; `version` and `desc` show on the card; `roles` lists the contract's own roles.
- `source` is a `.sol` file relative to the index URL. `contract` picks the contract in the file (default: the last one).
- `routes` (optional) is a Routes file relative to the index URL: an HTTP API mapping (`{ "version": 1, "functions": […], "routes": [{ "path", "fn" }] }`). Add API on an installed entry's page starts from it (when the Marketplace tab shows that index); without one, from every view function.
- Hosted ABIs are ignored: the app compiles the source. The index and source are untrusted; they only ever run in the chain's EVM.
- An installed contract records `market:<index url>#<id>@<version>;contract=<name>;sha256=<hex>`. The hash pins the source: if the file changes, the contract's page says the source has changed and shows no functions.

`KeyValueStore.sol`: string keys and values; `set`, `get`, `remove`, `keys`; events `Set(key, value, by)` and `Removed(key, by)`; its own writer list (starts as the deployer; `addWriter`, `removeWriter`, `writers`), separate from chain access.

`KeyValueStore.routes.json`: `values/:key` → `get`, `keys` → `keys`, `writers` → `writers`.

`OpenKeyValueStore.sol` (`open-kv`): the same `set`, `get`, `remove`, `keys` and events, with no writer list of its own: who may write is the chain's access (or a session's grant).

`OpenKeyValueStore.routes.json`: `values/:key` → `get`, `keys` → `keys`.

To serve it over HTTP: Add API on the installed KeyValueStore's page starts from this file, then `GET /chains/<chain>/api/<api>/values/<key>` answers `{"result": "…"}` for the API's callers.

`OpenKeyValueStore.sol` is the marketplace entry `open-kv` (`Open key–value store`, Storage, v0.1). It is what the welive.here page asks the approval page to deploy.
