# @evmb/workspace

What an app does, without UI: local chains (webevm, kept in browser storage), deploy to the worker with a code or vouched by an issuer, retrying a failed create without a new code, following deployed chains, and issuing, listing and revoking onboarding codes on root, opening chains shared with you, managing who has access (to several keys at once), an address book of contacts and groups, listing a chain's contracts, and installing contracts and calling them. Depends on `@evmb/node`, `@evmb/contracts` and `@evmb/keys`; `@evmb/app` is its first user. ADR-0026.

Test: `bun test packages/workspace`. End to end against the local worker: `make e2e-node` (runs `scripts/e2e-onboarding.ts`; starts the worker if needed).

## Shared chains, access, contracts

- `openShared(id, name?)`: add a cloud chain you can read by its id (trimmed, lowercased; `root` or a UUID). The record has status `shared` and is kept per key (`sharedBy`); `chains()` lists it only for the keys that added it. Nothing is added automatically. Default name: `Root` for `root`, otherwise `Chain <first 8 chars of id>`. An id already in your list returns that record. `forget(id)` removes your key from it (the record goes when no key is left). `canRead(id)` asks the worker whether your key may read it.
- `access(id)`: `{ admin, members: { address, role }[], me }` (any reader may call it; a local chain is read from its ChainAccess in the stored dump, not the worker). `grant(id, address, 'read' | 'write')` and `revoke(id, address)` are admin-only txs on the chain; revoke removes every role the address has, so it can't read afterwards. Txs on one chain run one at a time. A reverted tx throws its revert reason.
- `contracts(id)`: `{ name, address, recipe, params, access }[]`, from the chain's Aliases contract. It boots a short-lived follower per call (ponytail; cache later).
- Refusals (exact strings): `bad chain id`, `no such chain`, `no access to this chain`, `bad address`, `already a reader`, `already a writer`, `already the admin`, `can’t remove the admin`, `can’t remove yourself`, `This chain has no access list yet. Install a contract first.` (a local chain with no ChainAccess yet). `admin only` is checked before signing.

## Contract studio

- Recipes (`recipes.ts`): the string in `Aliases.recipe`, saying where a contract's ABI comes from. `builtin:<id>;sha256=<hex>` (sha256 of the creation bytecode), `market:<index url>#<id>@<version>;contract=<Solidity name>;sha256=<hex>` and `draft:<draft id>;contract=<Solidity name>;sha256=<hex>` (sha256 of the source's UTF-8 bytes, lowercase). `formatRecipe`, `parseRecipe` ('' or unknown gives undefined), `sha256Hex`, `validName`.
- `install(id, { name, abi, bytecode, args, recipe })`: deploys the contract and names it in the chain's Aliases (`register(name, address, recipe, params, 0)`), one after another on that chain's queue, so two installs started together both land in order. Where the browser has Web Locks, the queue also holds the lock `evmb-chain-<id>`, so two tabs (or the Workspaces before and after a key switch) don't overwrite each other's dump; without them, the queue is per Workspace. Name rule: 1-32 of `a-z`, `0-9`, `-`, not `access-controls`. `adminOf(id)`: the chain's ChainAccess read on every chain the same way (a local or unfinished chain's from its stored dump; a cloud chain's by signed eth_calls through the worker, no state download): `{ ok, admin, group? }`, `ok` from `isAdmin(me)` (an older ChainAccess: `admin() == me`), `group` the admin's Aliases name if listed (e.g. `admins`). `canInstall(id)`: its ChainAccess says I'm an admin (never on an unfinished chain). `adminRefusal(v)`: the copy for a refusal, `Only members of <group> can add here.` or `Only <short key> can add here.`. Local: applied to the stored dump in one block and saved. Cloud: submitted and mined.
- A new local chain is bootstrapped with its own ChainAccess and Aliases (recorded as `aliases`, `by` = you; its `admins` group is the ChainAccess admin); an older one without them gets the pair on its first install. `contracts(id)` reads a local chain's dump too.
- Cloud deploy of a local chain sends the dump plus a fresh setup pair (the chain's real ChainAccess and Aliases), then copies the local Aliases' names into it, one `register` each. If that fails the chain is `deployed` with `error: names not copied: <reason>`; `retryDeploy(id)` then copies only the names still missing. The local pair stays in state, unused (risk R71).
- `read(id, address, abi, fn, args)`, `write(id, address, abi, fn, args)` (simulated first, so a revert throws its reason before signing; one at a time per chain) and `events(id, address, abi, limit = 20)` (newest first). A cloud chain's events come from the worker's blocks, a local chain's from its dump.
- Drafts: `drafts()` (newest first), `saveDraft({ id?, name, source, from? })`, `deleteDraft(id)`; kept in this browser's storage for every key, not in chain state.
- Refusals (exact strings): `bad name`, `name taken`, `adminRefusal`'s copy (`Only members of <group> can add here.` or `Only <short key> can add here.`; an unfinished chain: `This chain wasn’t created; retry its deploy first.`) (all before signing), `deployed but not named: <reason>` (the contract is on the chain without a name), `names not copied: <reason>`, `bad marketplace index` (`@evmb/app`'s index parser).

## Contacts

- Types (`contacts.ts`): `Contact` (`kind` `self | person | device`, `source` `manual | url`, `keys`, `url`, `urlKeys`, `fetchedAt`, `fetchError`, `heldLabels`), `Group` (`members`: contact ids), `Ref`. A key is an address or an uncompressed public key; `keyAddress` maps either to a checksummed address (viem `publicKeyToAddress`) and compares case-insensitively.
- `contacts()` returns `{ contacts, groups }` and the first call creates the self contact (id `me`, name `You`). `saveContact` / `saveGroup` create (no `id`: new id and the next palette colour) or replace. `removeContact` refuses `You can’t delete yourself.` and drops the contact from every group. `removeGroup`.
- `fetchKeys(id, f = fetch)`: plain `fetch(url, { credentials: 'omit' })`, parsed by `parseKeyList` (`{ keys: [{ label, key }] }`, at most 100, any bad entry throws `bad key list`). A failure keeps the last `urlKeys`, records `fetchError` and `fetchedAt`, and the contact is saved either way.
- Pure helpers: `resolve(ref, contacts, groups, held)` gives `{ name, addresses, problems }` (deduplicated; You also includes the held addresses once; a contact's problems are `No public keys yet` or `No keys fetched from the URL yet` (none resolved) and `Key URL unreachable, using last known keys` (last fetch failed); a group's are each member's first problem as `<name>: <problem lowercased>`, and `Group has no members`), `nameFor(address, ...)`, `groupsOf`, `checkContactName`, `checkGroupName`, `checkKey`, `keyListJson`.
- `grantMany(id, addresses, role)` returns `{ granted, skipped, failed: { address, reason }[] }`. Admin only (`admin only`, before signing). Access is read once; duplicates count once; addresses that already have the role (or are the admin) are skipped; each send is one tx on the chain's queue, and a failed send is recorded while the rest still go. It does not throw for a failed send.
- Storage: IndexedDB `evmb-workspace` version 3 adds the stores `contacts` and `groups` (keyPath `id`) to `chains` and `drafts`; the `onblocked` / `onversionchange` handling from version 2 is kept. Contacts are per browser, for every key, and are not part of chain state.

## HTTP APIs

An API is the built-in `HttpApi` contract installed under a name; its Aliases params are `[target]`. Mapping format and the route: `packages/node/README.md`.

- `addApi(id, { name, target, routes })`: installs `http-api` (recipe `builtin:http-api;sha256=<hex>`) serving `target`. Refused before signing with the mapping's parse error. Creation uses a 10M gas limit.
- `api(id, name)`: `{ target, routes, admin, editors, callers }` (a read as me). `no such API` when the name isn't in Aliases.
- `setApiRoutes(id, name, routes)`: `setRoutes` as a tx; refused before signing with the parse error (over 8 KiB, a `:param` its fn lacks) or `editors only`. The signer needs chain Write to send it (risk R80).
- `setApiRole(id, name, who, 'editor' | 'caller', on)`: `setEditor` / `setCaller`; `admin only`.
- `callApi(id, name, path, query = '')` (`path` must already be URL-encoded, its segments percent-encoded as the app's `requestPath` builds it; `query` without `?`): `{ status, body }` as the worker would answer, as me. A local chain is served by `serveApi` on its dump; a cloud chain by the worker (signed `GET`).

## Identity and sessions

The same on every chain (plan 46, ADR-0041): a local chain's identity is read from and written to its dump like a deployed one's. Aliases names: `me` (KeyGroup), `profile`, `sessions`; built-in recipes `key-group`, `profile`, `sessions`.

- `identity(id)`: `{ keyGroup, profile, sessions, on, keys }`, or null until Aliases has the three names, or `'unsupported'` when the chain's ChainAccess predates sessions (no `sessions()`). There `setupIdentity` refuses before installing anything, and the other methods throw, with `OLD_CHAIN`: `This chain was created before sessions; create a new chain to use identity.`
- `setupIdentity(id)`: installs `me` (this key; its name is edited in Key entries), `profile` and `sessions`, skipping names already there so an interrupted setup resumes, then `ChainAccess.setSessions`. Admin only.
- `addKey(id, raw, name)` adds an address or `0x04` public key to `me` and `addDeployer`s it (so it is a writer too); `removeKey(id, key)` removes it and `removeWriter`s it. A key that approved sessions leaves them valid until they expire or are revoked (risk R89). Refusals: `bad key`, `members only`, `key exists`, `last key`.
- `sessions(id)`: every session with its grants named from Aliases. `approveSession(id, { key, origin, expiry, chainWrite, grants })` (the site hash is computed from `origin` and `key`; a revert such as `key belongs to another site` throws its reason), `revokeSession(id, key)`.
- `nodeUrl(id)`: the worker URL a site sends the chain's requests to.
- Pure helpers re-exported from `@evmb/node`: `abiHash`, `siteHash`, `parseSessionRequest`, `MAX_SESSION_S`.
