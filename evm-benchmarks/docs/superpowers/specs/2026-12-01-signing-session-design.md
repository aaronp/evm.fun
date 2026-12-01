# One current key: a signing session that delegates to a wallet — design

Date: 2026-12-01 · Status: approved (Aaron: "yes, write it up and build it") · Plan 53

## Intent

Aaron: the "You" concept is a dead design, superseded by the admin key group. "There's just a 'choose current key'.
This should be a simple mechanism, perhaps a `SigningSession { signer }` … `get session()`." It should delegate to a
selected wallet, and work for welive.here "as a wallet", pulling in only the minimal `@mychain/signer` dependency.

## Goals

- **`SigningSession` in `@mychain/signer`**: `{ key, wallet, grant, account }`, where `account` is a viem
  `LocalAccount` adapter whose `signTransaction`, `signMessage` (request auth only) and `signTypedData` all go through
  `grant.signer()` of the chosen wallet. One implementation: This browser is a wallet like any other.
  `createSessions(wallets)` → `{ current(), choose(wallet, request), clear(), onChange(fn) }` (the selected session;
  choosing asks the wallet for one grant; popup wallets are primed in the click as today).
- **Protocol `mychain-wallet/1` gains two payload kinds** (same `sign` op, same transport):
  - `{ kind: 'transaction', tx: { chainId, nonce, to?, data, gas } }` → the serialized signed transaction (value 0,
    fees 0, eip1559, as the app sends today);
  - `{ kind: 'request', request: { method, target, bodySha256, ts, nonce } }` → the EIP-191 signature of the worker's
    `cf-chain v1` auth message, built by the wallet from these fields.
- **Scope**: a grant may be **chain-wide** (`contract: '*'`, optionally `deploy: true`, optionally `chain: '*'` for "act as
  this key in this app") or narrow as today. `inScope` checks each kind: an Action as today; a transaction's `chainId`,
  `to` (`'*'` any; none = a deploy, needs `deploy`) and selector (`functions`); a request's target path is under
  `/chains/<chain>/` (or any chain for `'*'`). Out of scope → `out-of-scope`, as today.
- **Wallets**: `wallet-local` (This browser), `wallet-window` (client and serving end) and the Simple wallet sign the new
  kinds, with their existing decide/confirm policy (a `'*'` grant is shown as "act as this key on <chain | every chain>").
- **Minimal chain client in `@mychain/signer`**: `chainClient(url, account)` with `nonce(chain)`, `submit(chain, txs)`,
  `call(chain, to, data)` (signed requests), plus the session request/reply message types and `signRequest`.
  `@evmb/node` re-exports them, so nothing else changes.
- **Workspace and app**: the Workspace takes `sessions` instead of `me` + `keys`; every send, signed read and signature
  goes through `sessions.current()` (none → `SignInNeeded`). The app's profile menu chooses the **current key** (any key
  in any wallet); Sign in re-chooses it; New chain's governor defaults to it; "You" is renamed throughout app and docs.
  Authority stays in the contracts.
- **welive.here** depends only on `@mychain/signer` and viem: it picks a wallet, gets a session grant on its contract
  (narrow scope), and sets and reads values through `chainClient` with that session — no key of its own.

## Non-goals

- The worker's CORS for non-localhost origins (R87), Contacts from contract data (t-209), multi-key per chain.

## Approaches

- **A. One SigningSession that delegates to a wallet, protocol extended (chosen).** One path for every key.
- **B. Sessions only for This browser; other wallets via signed actions.** No protocol change, but two paths and
  welive.here still needs its own key.

## Claude's calls

- The package keeps its name `@mychain/signer`.
- `'*'` scopes are allowed only through a wallet's own confirm, never silently (decide policy shows it).
