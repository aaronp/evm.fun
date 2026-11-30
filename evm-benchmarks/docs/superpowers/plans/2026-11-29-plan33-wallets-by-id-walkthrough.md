# Plan 33: Wallets by id, deploy codes from a wallet, walkthrough — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A steel thread: wallets registered by opaque id, each key recording its wallet id, Onboarding codes issued by
a wallet key, and a guided, checked walkthrough in the mychain app in which root moves from an imported ROOT key to the
simple wallet.

**Architecture:** `createWallets()` in `@mychain/signer` is the registry; the workspace takes `wallets` and
`defaultWallet`, narrows `eligible()` keys to the chosen wallet id (read from KeyGroup's `signingUrl`), and routes
identity actions and code issuing through that wallet's grant. Onboarding extends `SignedActions`. The app registers
its wallets, replaces plan 32's wallet setting with "Sign with" (by wallet), and gains an app-local walkthrough engine.

**Tech Stack:** Solidity ^0.8.28, Bun, TypeScript, viem 2.58, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-29-wallets-registry-walkthrough-design.md`](../specs/2026-11-29-wallets-registry-walkthrough-design.md)

## Global Constraints

- Wallet ids are opaque strings; no parsing, prefixes or branching on an id (`if (id === …)`) in workspace or app logic.
- App registrations (exact ids, labels): `this-browser` "This browser", `manual` "Copy and paste", `simple-wallet` "Simple wallet" (URL `import.meta.env.VITE_SIMPLE_WALLET_URL ?? 'http://localhost:5181'`).
- Default wallet for keys with an empty wallet id: `this-browser`.
- A key's wallet id is KeyGroup's existing `signingUrl` field; no KeyGroup change.
- Refusal copy (exact): `No wallet "<id>" is set up in this app.` · `No key on this chain is held by <label>.` — nothing sent.
- Onboarding's constructor becomes `(IAllows issuers_, bytes32 salt)`; every caller passes 32 random bytes.
- Walkthrough id `root-moves-to-a-wallet`, title "Root moves to a wallet", the spec's six steps in order.
- Plan 32's rules stand: grant scope equals the request exactly; wallet key eligible; 65-byte signature; identity and codes are `mode: 'wallet'`.
- Fresh local deploy required (`make clear-local`, `make dev-services`); local only; no servers on 5173/5174/8080 in tests.
- Tests one file at a time (`cd packages/<p> && bun test <file>`). Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, `.run/`, root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`, `welive.here/`.

## Review Focus

1. A key whose wallet id this app hasn't registered (written by another app, e.g. `metamask`) → "Sign with" doesn't offer it; asking by that id refuses with the exact copy, nothing sent (Task 3, Task 4).
2. A walkthrough check that passes before its action happened → each check reads fresh state; step 1 fails until the ROOT key is imported; step 4 fails until a new code exists (Task 5).
3. The simple wallet's popup closed mid-step → the step shows the wallet copy and stays retryable; Next stays disabled (Task 5).
4. Add key with a wallet that holds no keys (fresh simple wallet) → the form says so and still offers paste; nothing added (Task 4).
5. An Onboarding `act` signed by a key not in root's `me` → refused (`issuers only`), no code stored (Task 1).

---

### Task 1: Onboarding accepts signed actions

**Files:**
- Modify: `packages/contracts/src/Onboarding.sol`, `packages/contracts/build.ts`/artifacts (rebuild), `packages/node/src/onboarding.ts` (deploy `Onboarding` with `[me, randomSalt()]`), callers found by `grep -rn "Onboarding, \[" packages`
- Test: `packages/contracts/onboarding.test.ts`

**Interfaces:**
- Produces: `Onboarding is SignedActions`; `onlyIssuer` and `issue`'s stored `issuer` use `_sender()`; `act(Action, sig)` from SignedActions; `redeem` unchanged.

- [ ] **Step 1:** Tests in `onboarding.test.ts` (update the existing deploys to pass a salt):
  - `act` signed by an issuer (a member of the `issuers` KeyGroup) issuing a code, submitted by a non-issuer → the code exists and `issuer` is the signer;
  - `act` revoking it, signed by the issuer → revoked;
  - `act` signed by a non-member → reverts `issuers only`; no code;
  - a direct `issue` from an issuer still works; `redeem` by anyone unchanged.
- [ ] **Step 2: Run** `cd packages/contracts && bun test onboarding.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; rebuild artifacts.
- [ ] **Step 4: Run** `onboarding.test.ts`, `actions.test.ts`, then the node files touching Onboarding (`grep -ln Onboarding packages/node/test`), each alone. Expected: PASS.
- [ ] **Step 5: Commit** `feat(contracts): Onboarding accepts signed actions (codes from a wallet key)`

### Task 2: `createWallets` registry

**Files:**
- Create: `packages/signer/src/wallets.ts`; modify `packages/signer/src/index.ts`, `packages/signer/README.md`
- Test: `packages/signer/test/wallets.test.ts`

**Interfaces:**
- Produces:
```ts
type Found = { ok: true; wallet: Wallet; label: string } | { ok: false; reason: 'not-found' }
interface Wallets { register(id: string, wallet: Wallet, label?: string): void; get(id: string): Found; list(): { id: string; label: string }[] }
function createWallets(): Wallets   // label defaults to id; re-registering an id replaces it
```

- [ ] **Step 1:** `wallets.test.ts`: register then `get` → `{ ok: true, wallet, label }`; unknown id → `{ ok: false, reason: 'not-found' }`; `list()` in registration order; two instances don't share registrations; re-register replaces.
- [ ] **Step 2–4:** Run `cd packages/signer && bun test test/wallets.test.ts` (FAIL), implement, run (PASS) plus `bun run build`.
- [ ] **Step 5: Commit** `feat(signer): createWallets — wallets registered by opaque id`

### Task 3: Workspace routes by wallet id; codes through a wallet

**Files:**
- Modify: `packages/workspace/src/workspace.ts`
- Test: `packages/workspace/test/actions.test.ts`, `identity.test.ts`, and the codes/onboarding test that issues codes (`grep -ln issueCode packages/workspace/test`)

**Interfaces:**
- Consumes: Task 1 (Onboarding `act`), Task 2 (`Wallets`).
- Produces:
```ts
type Options = { …; wallets: Wallets; defaultWallet: string }      // replaces plan 32's `wallet`
type KeyView = { …; walletId: string }                              // from signingUrl; '' kept as ''
walletOf(k: KeyView): string                                        // k.walletId || o.defaultWallet
addKey(id, raw, name, keyWallet: string, signWith?: string): Promise<void>   // keyWallet recorded in signingUrl
removeKey(id, key, signWith?: string); approveSession(id, a, signWith?: string); revokeSession(id, key, signWith?: string)
sessionGrant(id, contract, purpose, origin, signWith?: string): Promise<Grant>
issueCode(o, signWith?: string); revokeCode(hash, signWith?: string)
signers(id: string, contract: Address): Promise<{ id: string; label: string }[]>   // registered wallets holding ≥1 eligible key, defaultWallet first
```
`act(…, signWith = defaultWallet)`: `keys = eligible.filter(k => walletOf(k) === signWith)`; `wallets.get(signWith)` not
found → `No wallet "<signWith>" is set up in this app.`; `keys` empty → `No key on this chain is held by <label>.`;
then plan 32's grant path unchanged (cache keyed per wallet object). `issueCode`/`revokeCode` build the Onboarding
call and go through `act` with `eligible` = root's `me` members (root's `me` is Onboarding's issuers) instead of
`rootTx`. `eligible()` must return `KeyView`s (address + walletId) or a companion that does.

- [ ] **Step 1:** `actions.test.ts` (wallets built with `createWallets`, `localWallet`/`memoryWallet`):
  - `addKey(id, raw, 'phone', 'simple-wallet')` → the identity lists the key with `walletId === 'simple-wallet'`;
  - an action with `signWith: 'nope'` → exact not-found copy, tx count unchanged;
  - `signWith: 'w2'` registered but holding no eligible key → exact no-key copy, nothing sent;
  - a key with empty `walletId` is signed via `defaultWallet`;
  - `signers(id, contract)` lists only wallets with an eligible key, default first, and omits a key whose wallet id isn't registered;
  - `issueCode({…}, 'w2')` where `w2` holds a root `me` key → the code's issuer is that key; `revokeCode` likewise.
- [ ] **Step 2: Run** `cd packages/workspace && bun test test/actions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; update other workspace tests' Options (`wallets`, `defaultWallet`).
- [ ] **Step 4: Run** `actions.test.ts`, `identity.test.ts`, the codes test, `calls.test.ts`, each alone. Expected: PASS.
- [ ] **Step 5: Commit** `feat(workspace): route signing by wallet id; issue codes through a wallet`

### Task 4: The app: registered wallets, "Sign with" by wallet, Add key by wallet

**Files:**
- Modify: `packages/app/src/wallets/wallets.ts` (registry set-up), `src/state.tsx`, `src/App.tsx`, `src/identity/IdentityCard.tsx`, `src/identity/SessionsCard.tsx`, `src/identity/ApprovePage.tsx`, `src/onboarding/OnboardingPage.tsx`, `src/chains/ChainDetail.tsx`
- Delete: `src/wallets/WalletSetting.tsx` and `WalletChoice`/`loadChoice`/`saveChoice`/`walletFor`
- Create: `src/wallets/SignWith.tsx`
- Test: `packages/app/test/wallets.test.ts`, `identity.test.tsx`, `onboarding.test.tsx`, `approve.test.tsx`

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces:
```ts
function appWallets(deps: { keys: KeyStore; me?: Address; manual: ManualUi; simpleUrl: string }): { wallets: Wallets; prime(id: string): void }
// registers this-browser (browserWallet), manual (manualWallet), simple-wallet (windowWallet(popupLink(simpleUrl)));
// prime(id) primes the window wallet's popup when that id is a window wallet, else no-op (kept in a map, not by id test)
function SignWith(p: { options: { id: string; label: string }[]; value?: string; onChange(id: string): void }): JSX.Element | null  // hidden with < 2 options
```
- Chain keys card, Sessions card and the Onboarding page (issue/revoke) show `SignWith` from `ws.signers(chain, contract)`
  and pass the choice as `signWith`; each click calls `prime(choice)` before any `await` (plan 32's rule).
- **Add key**: a wallet `<select>` over `wallets.list()` (default `this-browser`); choosing one loads its `keys()`
  (priming a window wallet first) into a key `<select>`; "or paste an address" stays; none held →
  `<label> has no keys yet — create one there, or paste an address.`; Add calls `addKey(id, raw, name, walletId)`.
- ApprovePage passes `signWith: 'this-browser'`.

- [ ] **Step 1:** `wallets.test.ts`: `appWallets` registers the three ids with their labels; `prime('simple-wallet')` calls the popup's prime once (fake `window.open`); `prime('this-browser')` is a no-op. `identity.test.tsx`: Add key renders the wallet select and the no-keys copy; SignWith hidden with one option. `onboarding.test.tsx`: issue passes `signWith`. `approve.test.tsx`: `signWith: 'this-browser'`.
- [ ] **Step 2: Run** `cd packages/app && bun test test/wallets.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `wallets`, `identity`, `onboarding`, `approve`, `chains`, `sign` tests, each alone, then `bun run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): wallets by id — Sign with by wallet, Add key by wallet`

### Task 5: The walkthrough engine and "Root moves to a wallet"

**Files:**
- Create: `packages/app/src/walkthrough/types.ts`, `engine.ts`, `Ribbon.tsx`, `rootMovesToAWallet.ts`
- Modify: `src/App.tsx` (render the ribbon; navigation targets), `src/shell/ProfileMenu.tsx` (a "Walkthroughs" item)
- Test: `packages/app/test/walkthrough.test.ts`

**Interfaces:**
- Consumes: Tasks 3–4.
- Produces:
```ts
type Go = 'you' | 'root' | 'onboarding' | 'chains'
type Check = (ctx: { ws: Workspace; wallets: Wallets; me?: Address; state: Record<string, string> }) => Promise<{ pass: boolean; why: string }>
type Step = { id: string; title: string; text: string; go?: Go; check: Check }
type Walkthrough = { id: string; title: string; summary: string; steps: Step[] }
function advance(w: Walkthrough, i: number, result: { pass: boolean }): number   // i+1 only on pass
function parseAuto(text: string | null): number | null | undefined               // as packages/web/src/walkthrough/auto.ts
const rootMovesToAWallet: Walkthrough
```
- The ribbon (modelled on `packages/web`'s): the step list with ✓ / ▶, the current step's text and its check's `why`,
  Back/Next (Next enabled only on pass), "Check again", and `?auto=5s` pressing Next after the delay once the check
  passes. Steps naming a wallet page say "Approve in Simple wallet" and re-check every 2 s while shown.
- `state` carries values between steps (the ROOT address read in step 1, the issued code's hash in step 4).
- Step checks, exactly as the spec's six steps: they read root's `me` (keys and wallet ids), the wallet's `keys()`
  (step 1 only), `codes()` (step 4), and the chain list and its grant (step 6).

- [ ] **Step 1:** `walkthrough.test.ts`: `advance` moves only on pass; `parseAuto` cases (`5s`, `1500ms`, `off`, junk);
  `rootMovesToAWallet` has the six step ids in order; each step's check, driven with a fake `ws`/`wallets`, fails on
  the before-state and passes on the after-state (e.g. step 1 fails while `this-browser` holds no root `me` key;
  step 4 fails while `codes()` has no code by the simple wallet's key).
- [ ] **Step 2: Run** `cd packages/app && bun test test/walkthrough.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test alone, then `bun run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): walkthroughs — Root moves to a wallet`

### Task 6: Docs, risks, board, backlog

**Files:** `docs/adr/decisions.md` (ADR-0031: wallets by opaque id; a key's wallet id in `signingUrl`; Onboarding
signed actions; the app-local walkthrough), `docs/risks/risks.md` (R99 wallet ids are app-local names; rating
proposed, left for Aaron), `docs/board/board.md` (t-166 in Doing: this plan, with the walkthrough on a fresh deploy
as the unticked browser check; the spec's 13 backlog items as cards t-167…t-179 in Backlog in the spec's order; t-165
retitled "welive.here as a library wallet (backlog 2)"), `docs/architecture.md` (Signer seam: wallets by id),
`packages/app/README.md`, `examples/simple-wallet/README.md` (the walkthrough uses it). Confirm ids are free.

- [ ] **Step 1:** Write them in each file's existing format.
- [ ] **Step 2: Commit** `docs: plan 33 wallets by id, codes from a wallet, walkthrough (ADR-0031, backlog)`
