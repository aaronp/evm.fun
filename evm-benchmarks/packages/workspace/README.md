# @evmb/workspace

What an app does, without UI: local chains (webevm, kept in browser storage), deploy to the worker with a code or vouched by an issuer, retrying a failed create without a new code, following deployed chains, and issuing, listing and revoking onboarding codes on root, opening chains shared with you, managing who has access, listing a chain's contracts, and installing contracts and calling them. Depends on `@evmb/node`, `@evmb/contracts` and `@evmb/keys`; `@evmb/app` is its first user. ADR-0026.

Test: `bun test packages/workspace`. End to end against the local worker: `make e2e-node` (runs `scripts/e2e-onboarding.ts`; starts the worker if needed).

## Shared chains, access, contracts

- `openShared(id, name?)`: add a cloud chain you can read by its id (trimmed, lowercased; `root` or a UUID). The record has status `shared` and is kept per key (`sharedBy`); `chains()` lists it only for the keys that added it. Nothing is added automatically. Default name: `Root` for `root`, otherwise `Chain <first 8 chars of id>`. An id already in your list returns that record. `forget(id)` removes your key from it (the record goes when no key is left). `canRead(id)` asks the worker whether your key may read it.
- `access(id)`: `{ admin, members: { address, role }[], me }` (any reader may call it). `grant(id, address, 'read' | 'write')` and `revoke(id, address)` are admin-only txs on the chain; revoke removes every role the address has, so it can't read afterwards. Txs on one chain run one at a time. A reverted tx throws its revert reason.
- `contracts(id)`: `{ name, address, recipe, params, access }[]`, from the chain's Aliases contract. It boots a short-lived follower per call (ponytail; cache later).
- Refusals (exact strings): `bad chain id`, `no such chain`, `no access to this chain`, `bad address`, `already a reader`, `already a writer`, `already the admin`, `can’t remove the admin`, `can’t remove yourself`. `admin only` is checked before signing.

## Contract studio

- Recipes (`recipes.ts`): the string in `Aliases.recipe`, saying where a contract's ABI comes from. `builtin:<id>;sha256=<hex>` (sha256 of the creation bytecode), `market:<index url>#<id>@<version>;contract=<Solidity name>;sha256=<hex>` and `draft:<draft id>;contract=<Solidity name>;sha256=<hex>` (sha256 of the source's UTF-8 bytes, lowercase). `formatRecipe`, `parseRecipe` ('' or unknown gives undefined), `sha256Hex`, `validName`.
- `install(id, { name, abi, bytecode, args, recipe })`: deploys the contract and names it in the chain's Aliases (`register(name, address, recipe, params, 0)`), one after another on that chain's queue, so two installs started together both land in order. Name rule: 1-32 of `a-z`, `0-9`, `-`, not `access-controls`. `canInstall(id)`: a local chain no other key has installed on, or a cloud chain you are admin of. Local: applied to the stored dump in one block and saved. Cloud: submitted and mined.
- A local chain has no ChainAccess or Aliases until its first install, which sets up its own pair (recorded as `aliases`, with `by` = you). `contracts(id)` reads a local chain's dump too.
- Cloud deploy of a local chain sends the dump plus a fresh setup pair (the chain's real ChainAccess and Aliases), then copies the local Aliases' names into it, one `register` each. If that fails the chain is `deployed` with `error: names not copied: <reason>`; `retryDeploy(id)` then copies only the names still missing. The local pair stays in state, unused (risk R71).
- `read(id, address, abi, fn, args)`, `write(id, address, abi, fn, args)` (simulated first, so a revert throws its reason before signing; one at a time per chain) and `events(id, address, abi, limit = 20)` (newest first). A cloud chain's events come from the worker's blocks, a local chain's from its dump.
- Drafts: `drafts()` (newest first), `saveDraft({ id?, name, source, from? })`, `deleteDraft(id)`; kept in this browser's storage for every key, not in chain state.
- Refusals (exact strings): `bad name`, `name taken`, `admin only` (all before signing), `deployed but not named: <reason>` (the contract is on the chain without a name), `names not copied: <reason>`, `bad marketplace index` (`@evmb/app`'s index parser).
