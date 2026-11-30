# Signed actions and the Signer seam Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A key the app doesn't hold (welive.here's, `cast`'s, an imported one) authorises `KeyGroup.add`/`remove` and `Session.approve`/`revoke` by signing one EIP-712 action that anyone may submit, so root's original key can be removed by a key mychain.dev never held.

**Architecture:** An abstract `SignedActions` contract gives `act(Action, sig)`, EIP-712 with a per-instance salt, random-nonce replay protection and a `_sender()` that is the signer during `act`; `KeyGroup` and `Session` extend it. The worker gate admits `act` calls from any submitter. `packages/keys` gains a `Signer` (the test wallet wraps the key store); the workspace builds actions, signs held keys through the Signer, and hands back a `PendingAction` for unheld keys, which the app's sign dialog (Copy, `cast` and `bun` scripts, paste) completes.

**Tech Stack:** Solidity ^0.8.20 (`packages/contracts/build.ts`), TypeScript, Bun test, viem, webevm, React, Vite.

**Spec:** `docs/superpowers/specs/2026-11-28-signed-actions-design.md` (binding; read it). Background: `docs/architecture.md`.

## Global Constraints

- `Action` (exact): `struct Action { bytes data; bytes32 nonce; uint64 deadline; }`; `function act(Action calldata a, bytes calldata sig) external`; `event Acted(address indexed signer, bytes32 nonce)`.
- EIP-712 (exact): domain `name "mychain"`, `version "1"`, `chainId block.chainid`, `verifyingContract address(this)`, `salt` = the contract's constructor-given `bytes32`. Type string: `Action(bytes data,bytes32 nonce,uint64 deadline)`. The contract exposes EIP-5267 `eip712Domain()` so viem's `getEip712Domain` reads it.
- `act` refuses, with these revert strings: `expired` (`block.timestamp > deadline`), `nonce used` (per contract, a set of used nonces), `bad signature` (recovers to zero or malformed). It runs `a.data` against the same contract with `_sender()` = the signer, and bubbles the inner revert reason unchanged (`members only`, `last key`, `me only`, …). Direct calls keep `_sender() == msg.sender`.
- Constructors (exact): `KeyGroup(address key, string algorithm, string name, string signingUrl, bytes32 salt)`; `Session(address profile_, bytes32 salt)`. Every caller passes a fresh random 32-byte salt (`toHex(crypto.getRandomValues(new Uint8Array(32)))`).
- `KeyGroup.add`/`remove` authorise `_sender()` (`onlyMember`); `Session.approve`/`revoke` authorise `_sender()` (`onlyMe`), and `approvedBy` = `_sender()`. Every other signature and revert string unchanged.
- Gate: a tx from a non-writer is admitted when it is a plain call (has `to`, no `authorizationList`) whose data starts with the `act` selector. With sessions off and no `act` tx in the request, the 403 `<a> is not a writer on this chain` stays as today.
- Workspace actions: `deadline` = now + 3600 s; `nonce` = random 32 bytes; the inner call is simulated with `eth_call` from the approving key before signing; the `act` tx is sent from `o.me`.
- App: unheld keys are offered under "Sign with" only when the chain's ChainAccess admin is its `me` group (`groupAdmin`). Dialog scripts (exact shapes): `cast wallet sign --data '<json>' --interactive` and `KEY=0x… bun -e "import { privateKeyToAccount } from 'viem/accounts'; console.log(await privateKeyToAccount(process.env.KEY).signTypedData(JSON.parse(process.argv[1])))" '<json>'`, where `<json>` is the typed data with `types.EIP712Domain` included and `'` escaped for a shell.
- Existing chains aren't migrated; fresh deploy (`make clear-local`, `make dev-services`).
- Dev: local only; never `wrangler deploy`/`login`; never start servers on 5173, 5174, 8080 or 3025 in tests. App tests run one file at a time. Never print private keys.
- Commits: `git add` new files only, then `git commit --only -m "<msg>" -- <paths>`; message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git add .` / `git add -N`. Never commit `design/`, `.env.*`, `.run/`, the root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`.

## Review Focus

1. The pasted signature is for a different key than "Sign with" chose (or for another chain's KeyGroup at the same address) → refused locally before submit with a clear message, never sent (Task 3 and Task 4 tests).
2. The user takes longer than an hour, or pastes the same signature twice → `expired` / `nonce used` shown in the dialog, the key list unchanged (Task 1, Task 3 tests).
3. Removing the last key or a key already gone via a signed action → refused before the dialog opens (simulation), not after signing (Task 3 test).
4. A non-writer's batch mixing an `act` tx and a plain write → the `act` lands, the other is refused per tx (Task 2 test).
5. A held key (this browser's) still adds and removes keys with no dialog, and the popup's session approval still works (Task 3, Task 4 tests).

---

### Task 1: Contracts — `SignedActions`, KeyGroup and Session

**Files:**
- Create: `packages/contracts/src/SignedActions.sol`, `packages/contracts/actions.test.ts`
- Modify: `packages/contracts/src/KeyGroup.sol`, `packages/contracts/src/Session.sol`; regenerate artifacts (`bun build.ts`); every constructor caller: `packages/node/src/onboarding.ts` (`meArgs`, Session args), `packages/workspace/src/workspace.ts` `setupIdentity`, and the tests that deploy KeyGroup/Session (`grep -rn "KeyGroup\|Session" packages/*/test packages/contracts/*.test.ts`)

**Interfaces — Produces:** `act`, `eip712Domain`, `Acted`, the constructors above, from `@evmb/contracts` (`KeyGroup.abi`, `Session.abi`).

- [ ] Step 1: Tests in `actions.test.ts` (keys A, B, C; kg = KeyGroup(A, …, saltX); sign with viem `signTypedData` using `getEip712Domain`):
  - A signs `add(B)` data; C submits `act` → `isMember(B)`; `Acted(A, nonce)` emitted.
  - B (not a member) signs `add(C)` → reverts `members only`.
  - deadline in the past → `expired`; same action submitted twice → `nonce used`; garbage sig → `bad signature`.
  - a signature for kg2 (same args, saltY) submitted to kg → `members only` or `bad signature` (not a member add).
  - A signs `remove(A)` with A the only key → `last key`.
  - direct `add` by A still works; direct `add` by C still reverts `members only`.
  - Session(profile, salt): A signs `approve(K, …)`; C submits → `get(K).approvedBy == A`; A signs `revoke(K)` → revoked.
- [ ] Step 2: Run `cd packages/contracts && bun test actions.test.ts` → FAIL (no `act`).
- [ ] Step 3: Implement `SignedActions.sol` (abstract; `_sender()`, `act`, `eip712Domain`); extend KeyGroup and Session; add the salt constructor argument. How `_sender()` is carried (storage slot set during a self-call, or ERC-2771-style appended address) is the builder's; a nested `act` inside `act` must not let the inner signer be replaced by the outer.
- [ ] Step 4: Update every constructor caller to pass a random salt; `bun build.ts`.
- [ ] Step 5: Run contracts tests (`bun test` in `packages/contracts`), node tests (`bun test` in `packages/node`), each workspace test file → all pass.
- [ ] Step 6: Commit `feat(contracts): signed actions on KeyGroup and Session`.

### Task 2: Worker gate admits `act`

**Files:** Modify `packages/node/src/service.ts` (`#submit`); Test `packages/node/test/router-sessions.test.ts` (or a new `router-actions.test.ts`).

**Interfaces — Consumes:** `KeyGroup.abi` `act` (Task 1).

- [ ] Step 1: Tests, on root-identity root (`ensureRootIdentity` as in `test/root-identity.test.ts`) with stranger key S (no role):
  - S submits `act` carrying the root key's signed `add(B)` → mined; B is a member.
  - S submits `[act(...), plain write to Aliases]` → `act` mined, the write refused per tx `S can't write to …`.
  - S submits an `act` with a bad signature → result reverted (`bad signature`), not 403.
  - on a chain with sessions off: S's batch with no `act` → 403 `S is not a writer on this chain` (unchanged); with an `act` → admitted.
  - S submits a creation → refused `can't deploy` (unchanged).
- [ ] Step 2: Run → FAIL.
- [ ] Step 3: Implement in `#submit`: compute the `act` selector once from `KeyGroup.abi`; in the non-writer path admit txs matching the Global Constraints rule before asking `canCall`; move the sessions-off 403 to "no session and no `act` tx".
- [ ] Step 4: `bun test` in `packages/node` → all pass.
- [ ] Step 5: Commit `feat(node): admit signed actions from any submitter`.

### Task 3: Signer seam and workspace actions

**Files:**
- Create: `packages/keys/src/signer.ts` (export from `index.ts`); `packages/workspace/src/actions.ts`; `packages/workspace/test/actions.test.ts`
- Modify: `packages/workspace/src/workspace.ts` (`Options`, `addKey`, `removeKey`, `approveSession`, `revokeSession`, new `submitSigned`), `packages/workspace/src/index.ts`

**Interfaces — Produces:**
```ts
// @evmb/keys
type SignRequest = { purpose: string; typedData: TypedDataDefinition }
interface Signer { has(key: Address): Promise<boolean>; signTypedData(key: Address, r: SignRequest): Promise<Hex> }
function keyStoreSigner(ks: KeyStore): Signer   // the test wallet

// @evmb/workspace
type PendingAction = { chain: string; by: Address; purpose: string; to: Address; typedData: TypedDataDefinition; json: string }  // json: typed data incl. EIP712Domain, for the dialog
Options.signer?: Signer                          // default keyStoreSigner(o.keys)
addKey(id, raw, name, by?: Address): Promise<PendingAction | void>
removeKey(id, key, by?: Address): Promise<PendingAction | void>
approveSession(id, a, by?: Address): Promise<PendingAction | void>
revokeSession(id, key, by?: Address): Promise<PendingAction | void>
submitSigned(p: PendingAction, sig: Hex): Promise<void>
function checkSignature(p: PendingAction, sig: Hex): Promise<boolean>  // recovers to p.by
```
`by` defaults to `o.me`. Held `by` (`signer.has`) → signed and submitted, returns void. Unheld → returns the `PendingAction` (nothing sent).

- [ ] Step 1: Tests in `actions.test.ts` (harness root with identity; this browser's key in `me`; outside key X held only by the test as a viem account, added to `me`):
  - `removeKey(root, rootKey, X)` returns a PendingAction; its `json` parsed and signed by X with viem → `submitSigned` lands; rootKey no longer in `identity().keys`.
  - `checkSignature` with a signature by another key → false, and `submitSigned` throws `That signature isn’t from <short X>.` without submitting.
  - `removeKey` that would leave no key → throws `last key` before returning a PendingAction.
  - `submitSigned` twice with the same signature → throws `nonce used`.
  - `addKey(root, B, 'b')` with `by` = this browser's key → void, B a member (through `act`: the `Acted` event's signer is this key).
  - `revokeSession` by X → PendingAction → signed → session revoked.
- [ ] Step 2: Run `bun test test/actions.test.ts` in `packages/workspace` → FAIL.
- [ ] Step 3: Implement `keyStoreSigner` (resolve, then `signTypedData`), `actions.ts` (build typed data from `getEip712Domain`; json with `EIP712Domain`; `checkSignature` with `recoverTypedDataAddress`), and the four methods via one private `act(id, purpose, by, call)`. On a non-group-admin chain the role call (`addDeployer`/`removeWriter`) still goes directly from `o.me` in the same submit, after the `act`.
- [ ] Step 4: Each workspace test file → pass (`identity.test.ts`, `access.test.ts` especially).
- [ ] Step 5: Commit `feat(workspace): Signer seam and signed identity actions`.

### Task 4: App — Sign with and the sign dialog

**Files:**
- Create: `packages/app/src/identity/SignDialog.tsx`; `packages/app/test/sign.test.tsx`
- Modify: `packages/app/src/identity/IdentityCard.tsx` (`ChainKeysCard`), `packages/app/src/identity/SessionsCard.tsx`, `packages/app/src/App.tsx`, `packages/app/src/identity/ApprovePage.tsx` (passes `by` = this key; result void)

**Interfaces — Consumes:** Task 3's methods, `PendingAction`, `checkSignature`.

- [ ] Step 1: Tests in `sign.test.tsx`:
  - ChainKeysCard with `groupAdmin` lists "Sign with" options: held keys first, then the others; without `groupAdmin`, only held keys.
  - Remove with an unheld key chosen → the dialog opens titled with `purpose`; shows the JSON, Copy, the `cast` script and the `bun` script exactly as Global Constraints, each with Copy.
  - Pasting a signature that `checkSignature` rejects → `That signature isn’t from <short key>.`, Submit disabled; a good one → Submit calls `submitSigned`; an `expired`/`nonce used` rejection shows in the dialog.
  - Sessions card Revoke with an unheld key → the same dialog.
  - A held key → no dialog; `onRemove` resolves as today.
- [ ] Step 2: Run `bun test test/sign.test.tsx` in `packages/app` → FAIL.
- [ ] Step 3: Implement. Copy uses `navigator.clipboard.writeText`. JSON shown in a read-only `<pre>`. House style (`theme.ts`, `IdentityCard` helpers).
- [ ] Step 4: Run each touched app test file (`sign`, `identity`, `approve`, `chains`) alone, and `bun run build` in `packages/app` → pass.
- [ ] Step 5: Commit `feat(app): sign identity actions with a key this browser doesn't hold`.

### Task 5: Docs, risks, board

**Files:** `docs/adr/decisions.md` (ADR-0029: signed actions as the unit of authority; salt, random nonces, any submitter), `docs/risks/risks.md` (spam via `act`; blind signing; rating proposed, left for Aaron), `docs/board/board.md` (card t-163 in Doing with the spec's browser check unticked), `packages/app/README.md` and `packages/contracts/README.md` (signed actions), `docs/identity.md` status line (slice: signed actions, plan 31).

- [ ] Step 1: Write them; follow the existing entries' format.
- [ ] Step 2: Commit `docs: plan 31 signed actions (ADR-0029, risks, board)`.
