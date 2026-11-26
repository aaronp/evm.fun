# @evmb/workspace

What an app does, without UI: local chains (webevm, kept in browser storage), deploy to the worker with a code or vouched by an issuer, retrying a failed create without a new code, following deployed chains, and issuing, listing and revoking onboarding codes on root, opening chains shared with you, managing who has access, and listing a chain's contracts. Depends on `@evmb/node`, `@evmb/contracts` and `@evmb/keys`; `@evmb/app` is its first user. ADR-0026.

Test: `bun test packages/workspace`. End to end against the local worker: `make e2e-node` (runs `scripts/e2e-onboarding.ts`; starts the worker if needed).

## Shared chains, access, contracts

- `openShared(id, name?)`: add a cloud chain you can read by its id (trimmed, lowercased; `root` or a UUID). The record has status `shared` and is kept per key (`sharedBy`); `chains()` lists it only for the keys that added it. Nothing is added automatically. Default name: `Root` for `root`, otherwise `Chain <first 8 chars of id>`. An id already in your list returns that record. `forget(id)` removes your key from it (the record goes when no key is left). `canRead(id)` asks the worker whether your key may read it.
- `access(id)`: `{ admin, members: { address, role }[], me }` (any reader may call it). `grant(id, address, 'read' | 'write')` and `revoke(id, address)` are admin-only txs on the chain; revoke removes every role the address has, so it can't read afterwards. Txs on one chain run one at a time. A reverted tx throws its revert reason.
- `contracts(id)`: `{ name, address, recipe, params, access }[]`, from the chain's Aliases contract. It boots a short-lived follower per call (ponytail; cache later).
- Refusals (exact strings): `bad chain id`, `no such chain`, `no access to this chain`, `bad address`, `already a reader`, `already a writer`, `already the admin`, `can’t remove the admin`, `can’t remove yourself`. `admin only` is checked before signing.
