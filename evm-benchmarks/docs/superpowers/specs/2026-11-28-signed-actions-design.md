# Signed actions and the Signer seam: a key the app doesn't hold rotates root — design

Date: 2026-11-28 · Status: draft for approval
Background: [`docs/architecture.md`](../../architecture.md) (roadmap step 1). Builds on plan 30
([`2026-11-27-root-identity-design.md`](2026-11-27-root-identity-design.md)).

## Intent

mychain.dev should know only public keys and metadata, and check signatures. Getting a signature (the transport) is
a separate concern, so wallets (welive.here, a test wallet, others) evolve independently of chains and contracts.

The moment that proves it: **a welive.here key, added to root's `me`, removes the root key, and the app never holds
it.** The app shows the action to sign, with Copy and a script; the signature is made outside (welive.here, `cast`,
the imported key) and pasted back.

## Goals

- **Signed actions.** A `me` key authorises a call by signing one EIP-712 message; anyone may submit it; the
  contract checks the signature. For `KeyGroup.add`/`remove` and `Session.approve`/`revoke`.
- **The Signer seam, for actions.** The workspace asks a `Signer` for action signatures instead of reaching into the
  key store. The test wallet (today's key store: generate, import) is one Signer; copy/paste is another. **Claude's
  call:** this slice adds the Signer next to `KeyStore`, for actions only. This device's own key (`o.me`) still signs
  requests and the `act` transactions through the key store, as today. Moving all of the workspace's signing behind
  the Signer comes with the package split (roadmap step 6).
- **The app's sign dialog.** For a key this browser doesn't hold, Add key / Remove (Chain keys card) and Revoke
  (Sessions card) show the action, Copy, a signing script, and a field to paste the signature. The app submits it.
- **Keys this browser does hold** keep working as today, now through the same path (signed by the test wallet).

## Non-goals

- The welive.here popup/`postMessage` transport and signing URLs (roadmap step 3).
- Thresholds, the inbox, recovery (step 4). Policy references for the host (step 2).
- Signed actions for ChainAccess admin functions or other contracts.
- A "+ new session" flow outside the site approval popup. (The Sessions card's Revoke gets the dialog; approving a
  session for a key in hand stays the popup's job.)
- Migrating existing chains: a fresh deploy (`make clear-local`, `make dev-services`) gets the new KeyGroup and
  Session.

## Anti-goals

- **Replay.** A signature must work once, on one contract instance, on one chain, before its deadline. Chains share
  an EVM chain id and contracts can share addresses across chains (same deployer, same nonce), so chain id and
  address are not enough.
- **Locking root.** The last key still can't be removed, however authorised.
- **The submitter gaining anything.** Whoever submits a signed action acts with the signer's authority for that one
  call only; submitting never makes them a writer.
- **mychain.dev seeing a private key** for a copy/paste key: none is ever pasted, only a signature.

## Constraints

- secp256k1, EIP-712 (`eth_signTypedData_v4`), so `cast wallet sign --data` and viem's `signTypedData` work.
- House style of `KeyGroup.sol`, `Session.sol`; Solidity ^0.8.28 for SignedActions (transient).
- The worker gate's split stays: it checks the request signer. Signed actions are a new, narrow admission (below).
- Local only; no deploys.

## Approaches

- **A. The wallet signs ordinary transactions.** No contract changes, but two signatures (tx and request), stale
  nonces for copy/paste, and one sender per tx rules out thresholds.
- **B. Signed actions checked by contracts (chosen by Aaron).** One signature, nothing stale, and the same unit the
  inbox and `kt` will collect. Costs contract work and a gate change.

## Design

### Contracts

- **`SignedActions` (abstract base).** `act(Action a, bytes sig)` where
  `Action { bytes data; bytes32 nonce; uint64 deadline }`.
  - EIP-712 domain: `name "mychain"`, `version "1"`, `chainId block.chainid`, `verifyingContract address(this)`,
    `salt` = a per-instance value fixed at construction (a constructor argument the deployer picks at random), so two
    same-address contracts on different chains don't accept each other's signatures.
  - Checks: `block.timestamp <= deadline`; the nonce is unused (per contract, a set: **Claude's call**, random nonces
    so copy/paste can't go stale and signatures can be made in any order); recovered signer non-zero.
  - Runs `data` against `this` with the signer as the sender: the contract's `_sender()` returns the signer during
    `act`, `msg.sender` otherwise. Modifiers (`onlyMember`, `onlyMe`) use `_sender()`.
  - `domain()` view (or the salt) so clients can build the message.
- **`KeyGroup`** and **`Session`** extend it; `add`, `remove`, `approve`, `revoke` authorise `_sender()`. `Session`'s
  `approvedBy` records the signer. Constructors gain the salt.
- Events unchanged; `act` emits `Acted(signer, nonce)`.

### Worker gate (`packages/node/src/service.ts`)

A tx from a non-writer is admitted when it is a plain zero-value call (not a creation, no authorisations) to `act` (by
selector) on a contract that answers `eip712Domain()` with name `mychain` (one `eth_call` per target per request; a
revert or bad decode is not admitted, so a contract's `fallback()` can't be reached this way). The contract is the
authority; a bad signature reverts like any other tx. **Claude's call**: no list of contracts that accept actions. On a chain with
sessions off, the same admission applies (today such a non-writer is 403'd before any tx is read).

### Signer seam (`packages/keys`, `packages/workspace`)

```ts
type SignRequest = { purpose: string; typedData: TypedData }   // purpose: shown to the user, e.g. "Remove 0x12…ab from root's keys"
interface Signer { has(key: Address): Promise<boolean>; signTypedData(key: Address, r: SignRequest): Promise<Hex> }
```

- The test wallet implements it over `BrowserKeyStore` (unlock as today).
- The workspace builds the action (`data`, random `nonce`, `deadline` = now + 1 hour: **Claude's call**), asks the
  Signer, then submits `act` from **this device's own key** for the chain (any key: it needs no role). Identity
  actions (`addKey`, `removeKey`, `revokeSession`, `approveSession`) take the approving key as an argument.
- When no Signer holds the approving key, the workspace returns the request instead (`needsSignature`), and the app
  shows the dialog; `submitSigned(id, request, sig)` sends it.

### App (`packages/app`)

- **Which key approves.** Chain keys card and Sessions card get a "Sign with" choice: keys in `me`, those this
  browser holds first. Default: a held key; if none, the first key (copy/paste).
  **Claude's call:** keys this browser doesn't hold are offered only on chains whose ChainAccess admin is their `me`
  group (root today). Elsewhere Add key / Remove also send a ChainAccess role call (`addDeployer`, `removeWriter`),
  which only the plain-key admin can send, so a signed `remove` alone would leave the removed key a writer. Those
  chains keep held keys only until they're born with `me` too.
- **Before the dialog**, the workspace checks the inner call with an `eth_call` from the chosen key, so an action
  that would revert (the last key, no such key) is refused before anyone signs.
- **Sign dialog.** Title from `purpose`. Shows the typed data as JSON with **Copy**, and two scripts with Copy:
  - `cast wallet sign --data '<json>' --private-key "$KEY"` (or `--interactive`);
  - a few lines of `bun`/viem (`privateKeyToAccount(process.env.KEY).signTypedData(<json>)`).
  A field to paste the signature, checked locally (recovers to the chosen key) before **Submit**. Errors (expired,
  wrong key, used nonce) shown in place.

## Risks

- **Spam via `act`.** Anyone reaching the gate can submit reverting `act` txs. Accepted locally; rate limits or a
  submitter policy later.
- **Blind signing.** Copy/paste shows JSON; welive.here should render `purpose` and the decoded call. The dialog shows
  purpose and the JSON; the decoded call is the wallet's job (step 3).
- **Sessions outlive their approver** (S3) and **a stolen `me` key removes the others** (D4): still open; thresholds
  are step 4.

## Verifying

- Contract tests: `act` by a member adds/removes a key; a non-member's signature, an expired deadline, a reused nonce,
  a signature for another salt or address are refused; the last key still can't go; direct calls still work;
  `Session.approve` via `act` records the signer.
- Worker tests: a non-writer's `act` tx is admitted (sessions on and off); a non-writer's other txs still refused.
- Workspace tests: a held key signs through the test wallet; an unheld key returns `needsSignature`, and
  `submitSigned` with a `cast`-style signature lands.
- App render tests: the dialog (JSON, both scripts, paste, local check, errors).
- **Browser check:** fresh deploy; import `ROOT_ADMIN_KEY`; generate this browser's own key and add it to root
  (as plan 30); add a key made outside (welive.here, or `cast wallet new`) to root; choose the outside key under Sign
  with; Remove the root key; copy the script, sign outside, paste, submit. The root key is gone, done by a key the app
  never held; the browser's own key still reads root (reads still need a signed request from a key root allows, so
  the app keeps a device key of its own in `me`).

## Left to the builder

Gas limits, exact copy, the base contract's name, how `_sender()` is carried (a storage slot or ERC-2771-style
self-call), test layout.
