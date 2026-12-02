# @mychain/signer

The signing seam: an app asks a `Wallet` for a `Grant` scoped to a chain, contract and purpose; the wallet picks
the key; the grant gives a `Signer` that signs EIP-712 typed data (65-byte signatures) only within its scope.

- `@mychain/signer`: the types, `WalletError`, `inScope(scope, mode, payload)`, and the `mychain-wallet/1` protocol
  (`parseRequest`, `parseReply`).
- `KeyGenerator { algorithms; generate({ algorithm }) }` and `KeyStore { import() }`: optional `Wallet.generator` / `Wallet.store`, returning `KeyInfo`. An algorithm not listed is `WalletError('unavailable')`; a cancelled import is `denied`. Protocol ops `generate` and `import`. A wallet with neither is complete; wallets hold keys and sign, key metadata lives on chain (ADR-0033).
- `@mychain/signer/conformance`: `conformance(name, setup)` registers the `bun:test` cases every wallet must pass.
- A `Signer.sign` implementation must call `inScope(grant.scope, grant.mode, payload)` and reject
  `WalletError('out-of-scope')` when it is false; the scope check lives in the signer, not in its caller.
- `@mychain/signer/memory`: `memoryWallet()`, one random key in memory (with a generator and store), for tests.
- `createWallets()`: a registry of wallets by opaque id (`register(id, wallet, label?)`, `get(id)` → `Found`,
  `list()`); `get` of an unknown id is `{ ok: false, reason: 'not-found' }`. Callers never parse an id.
- `createSessions(wallets)`: the one current key (plan 53, ADR-0049). `choose(wallet, request)` asks that wallet for one
  grant and makes it the current `SigningSession { key, wallet, grant, account }`, whose viem `account` signs transactions,
  the worker's request auth and Actions through the grant; `current()`, `clear()`, `onChange(fn)`. A dropped grant is
  revoked. A session whose signer refuses `unavailable`, `revoked` or `not-found` is cleared. Its account's `signAuth(fields +
  body)` signs request auth with the body, which `signRequest` uses when present (`chainClient`, `workerRequest` and node's
  `NodeClient` go through it): a narrow grant signs only its chain's nonce, submit and a call to its contract, body checked
  against `bodySha256`; `signMessage` (no body) only under a `'*'` grant. `@evmb/workspace` and the app sign everything
  through `current()`.

Depends only on `viem` (peer). `bun run build` writes `dist/` (what `default` resolves to); bun and workers (the `workerd`/`worker` conditions wrangler's esbuild uses) build from `src/`, so the chain worker never bundles a stale dist; tests run one file at a time (`bun run test`).
