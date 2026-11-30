# Plan 32: Wallets, grants and signers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One signing seam, `@mychain/signer` (wallet → grant → signer), with a conformance suite; two wallet
packages (local, window); a simple browser wallet at its own origin; the workspace and app moved onto it.

**Architecture:** `@mychain/signer` holds types, the scope check, the `mychain-wallet/1` protocol and the conformance
suite, depending only on viem. `@mychain/wallet-local` wraps any `KeyStore`; `@mychain/wallet-window` speaks the
protocol over a link (popup in the browser, an in-memory pair in tests). The workspace asks `Options.wallet` for a
grant per (chain, contract), with `eligible()` naming the keys that qualify; the app picks the wallet.

**Tech Stack:** Bun workspaces (isolated linker), TypeScript, viem 2.58, React (app), `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-29-wallet-grant-signer-design.md`](../specs/2026-11-29-wallet-grant-signer-design.md)

## Global Constraints

- Package names and dirs: `@mychain/signer` (`packages/signer`), `@mychain/wallet-local` (`packages/wallet-local`),
  `@mychain/wallet-window` (`packages/wallet-window`). Others stay `@evmb/*`.
- Publishable shape (as `welive.here/packages/keys-core/package.json`): `version` `0.1.0`, `type: module`, `exports`
  `"."` with `bun` → `./src/index.ts` and `default` → `./dist/index.js`, `files: ["dist","src"]`, a `build` script
  (`bun build ./src/index.ts --outdir dist --target browser --packages external`). Not `private`. Never `npm publish`.
- `@mychain/signer` depends only on `viem` (peer dependency `^2.58.1`). It never imports `@evmb/*`.
- Wallets sign EIP-712 typed data only; signatures are 65 bytes (`/^0x[0-9a-fA-F]{130}$/`).
- `WalletError.code` ∈ `'denied' | 'not-found' | 'out-of-scope' | 'revoked' | 'unavailable'`.
- Protocol messages carry `v: 'mychain-wallet/1'`; the serving end takes the origin from the browser event, never
  from the message.
- Refusal copy (exact): `This wallet's key isn't one this chain allows for <purpose>.`
- Session-mode grants: `Session.approve(o.me, siteHash(origin, o.me), expiry, false, [{ target, read: true, write: true }])`, default expiry 30 days; identity actions always `mode: 'wallet'`.
- Simple wallet serves on port **5181**. No servers on 5173, 5174, 8080 in tests.
- Tests run one file at a time (`cd packages/<p> && bun test <file>`); the whole suite segfaults Bun.
- Commit with `git add <new files>` then `git commit --only -m "…" -- <paths>`; messages end
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, `.run/`, the root
  `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`, `welive.here/`.
- After adding a package, run `bun install` (local link only; no new external dependencies).

## Review Focus

1. A wallet's grant names a key not in `GrantRequest.keys` → the workspace refuses with the exact copy and sends nothing (Task 4).
2. A protocol message from an unexpected origin → `serveWallet` ignores it (no reply); `windowWallet` ignores replies not from the wallet's origin (Task 3).
3. The user closes the wallet popup mid-request → the pending call rejects `unavailable` within a second, not hanging (Task 3).
4. A cached grant the wallet has since revoked (or forgotten) → the workspace drops it and asks for a new grant once, then surfaces `revoked` (Task 4).
5. A payload for the granted contract but another salt, chain id or function → `out-of-scope`, nothing signed (Task 1, conformance).

---

### Task 1: `@mychain/signer` — types, scope check, protocol, conformance suite

**Files:**
- Create: `packages/signer/package.json`, `packages/signer/README.md`, `packages/signer/src/index.ts`,
  `src/types.ts`, `src/scope.ts`, `src/protocol.ts`, `src/conformance.ts`, `src/memory.ts` (a trivial in-memory
  wallet for the suite's own test and for other packages' tests)
- Test: `packages/signer/test/scope.test.ts`, `test/protocol.test.ts`, `test/conformance.test.ts`

**Interfaces — Produces** (exported from `@mychain/signer`; `conformance` from `@mychain/signer/conformance`,
`memoryWallet` from `@mychain/signer/memory`, each an `exports` entry):

```ts
type KeyInfo = { address: Address; label?: string; group?: string }
type Scope = { chain: string; chainId: number; salt?: Hex; contract: Address; functions?: Hex[]; session?: Address }
type GrantRequest = Scope & { purpose: string; keys: Address[]; origin?: string }
type TypedDataJson = { domain: { name?: string; version?: string; chainId?: number; verifyingContract?: Address; salt?: Hex }; types: Record<string, { name: string; type: string }[]>; primaryType: string; message: Record<string, unknown> }
type Payload = { kind: 'typed'; typedData: TypedDataJson }
interface Wallet { keys(): Promise<KeyInfo[]>; grant(r: GrantRequest): Promise<Grant> }
interface Grant { readonly key: KeyInfo; readonly scope: Scope; readonly mode: 'wallet' | 'session'; signer(): Signer; revoke(): Promise<void> }
interface Signer { readonly key: KeyInfo; sign(p: Payload, purpose: string): Promise<Hex> }
class WalletError extends Error { readonly code: WalletErrorCode; constructor(code: WalletErrorCode, message?: string) }
function inScope(scope: Scope, mode: Grant['mode'], p: Payload): boolean
// protocol
const PROTOCOL = 'mychain-wallet/1'
type Request = { v: typeof PROTOCOL; id: string } & ({ op: 'keys' } | { op: 'grant'; request: Omit<GrantRequest, 'origin'> } | { op: 'sign'; grant: string; payload: Payload; purpose: string } | { op: 'revoke'; grant: string })
type Reply = { v: typeof PROTOCOL; id: string } & ({ ok: true; result: unknown } | { ok: false; code: WalletErrorCode; message: string })
type Ready = { v: typeof PROTOCOL; op: 'ready' }
function parseRequest(m: unknown): Request | undefined   // undefined: not ours / malformed
function parseReply(m: unknown): Reply | Ready | undefined
// grant results over the wire: { grant: string /* id */, key: KeyInfo, scope: Scope, mode }
// conformance
type Harness = { wallet: Wallet; held: Address; answer(next: 'approve' | 'deny'): void; close?(): Promise<void> }
function conformance(name: string, setup: () => Promise<Harness>): void
// memory
function memoryWallet(o?: { mode?: Grant['mode'] }): Harness   // one random key, answers as told
```

`inScope`: `domain.chainId === scope.chainId`, `domain.salt` equals `scope.salt` when set, and:
`mode 'wallet'` → `verifyingContract === scope.contract`, and when `functions` is set the first 4 bytes of
`message.data` are one of them; `mode 'session'` → `verifyingContract === scope.session`, `message.data` decodes as
`approve(address,bytes32,uint64,bool,(address,bool,bool)[])` and every grant's `target === scope.contract`
(addresses compared case-insensitively).

- [ ] **Step 1: Write the failing tests**

`scope.test.ts`: `inScope` true for a matching Action payload; false for another `chainId`, another `salt`,
another `verifyingContract`, a selector outside `functions`; `session` mode true for an `approve` whose grant targets
`scope.contract`, false when a grant targets another contract or `verifyingContract` isn't `scope.session`.
`protocol.test.ts`: `parseRequest` round-trips each op; returns `undefined` for a wrong `v`, a missing `id`, an
unknown `op`, a non-object. `conformance.test.ts`: `conformance('memory', async () => memoryWallet())`.

The suite registers these cases (each `test(\`${name}: …\`)`):
- `keys()` includes `held`;
- `grant({…, keys: [held]})` with `answer('approve')` → `grant.key.address === held`;
- its signer's signature is 65 bytes and `recoverTypedDataAddress` gives `held`;
- an out-of-scope payload (another `verifyingContract`) rejects `WalletError` `out-of-scope` (no signature);
- after `grant.revoke()`, `sign` rejects `revoked`;
- `answer('deny')` → `grant` rejects `denied`;
- `grant({…, keys: [<random address>]})` rejects `not-found`.

- [ ] **Step 2: Run** `cd packages/signer && bun test test/scope.test.ts` (and the other two). Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the files above; `memoryWallet` signs with a viem `privateKeyToAccount(generatePrivateKey())` and applies `inScope`.
- [ ] **Step 4: Run** the three test files, each alone. Expected: PASS. Run `bun run build` in `packages/signer`: `dist/index.js` written.
- [ ] **Step 5: Commit** `feat(signer): @mychain/signer — wallet, grant, signer, scope check, protocol, conformance`

### Task 2: `@mychain/wallet-local` and the key store's `Unlocked`

**Files:**
- Create: `packages/wallet-local/package.json`, `README.md`, `src/index.ts`
- Modify: `packages/keys/src/types.ts` (rename `Grant` → `Unlocked`, `WithGrantOptions` → `UnlockOptions`,
  `withGrant` → `withUnlocked`), `packages/keys/src/browserKeyStore.ts`, `packages/keys/src/passphrase.ts`, and
  their callers (`grep -rn "withGrant\|WithGrantOptions" packages --include='*.ts' --include='*.tsx'`)
- Test: `packages/wallet-local/test/local.test.ts`; `packages/keys/test/keys.test.ts` (rename only)

**Interfaces:**
- Consumes: Task 1's types, `inScope`, `conformance`, `WalletError`.
- Produces:
```ts
type Decision = { key: Address; mode: Grant['mode']; policy: 'auto' | 'confirm' } | 'deny'
type LocalPolicy = {
  decide(r: GrantRequest, held: Address[]): Promise<Decision>       // held: r.keys this store holds
  confirm(r: GrantRequest, p: Payload, purpose: string): Promise<boolean>   // only for policy 'confirm'
}
function localWallet(ks: KeyStore, policy: LocalPolicy, store?: Storage): Wallet  // remembers grants per (origin, chain, contract) in `store` (default: none)
```
`grant` with none of `r.keys` held rejects `not-found` (before `decide`); `decide` returning `'deny'` rejects
`denied`; a remembered grant for the same (origin, chain, contract, key) is returned without calling `decide`.
`sign` checks `inScope` (`out-of-scope`), revoked (`revoked`), `confirm` when policy is `confirm` (`false` → `denied`),
then signs via `ks.resolve(key, purpose).withSigner(a => a.signTypedData(…))`.

- [ ] **Step 1:** `local.test.ts`: `conformance('local', …)` over a `BrowserKeyStore` on in-memory persistence
  (as `packages/keys/test/keys.test.ts` builds one) with a policy driven by `answer`; plus: a remembered grant
  skips `decide`; `confirm` returning false rejects `denied`.
- [ ] **Step 2: Run** `cd packages/wallet-local && bun test test/local.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; do the `keys` renames (no behaviour change).
- [ ] **Step 4: Run** `local.test.ts` and `cd packages/keys && bun test test/keys.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(wallet-local): a Wallet over any KeyStore; keys: Grant → Unlocked`

### Task 3: `@mychain/wallet-window` — both ends of the protocol

**Files:**
- Create: `packages/wallet-window/package.json`, `README.md`, `src/index.ts`, `src/client.ts`, `src/serve.ts`,
  `src/links.ts`
- Test: `packages/wallet-window/test/window.test.ts`

**Interfaces:**
- Consumes: Task 1 (`parseRequest`, `parseReply`, `PROTOCOL`, types); tests use Task 1's `memoryWallet` or Task 2's
  `localWallet`.
- Produces:
```ts
type Link = { post(m: unknown): void; onMessage(fn: (m: unknown, origin: string) => void): () => void; closed(): boolean; close(): void }
function windowWallet(open: () => Promise<Link>): Wallet       // opens on first call, reuses while open, reopens if closed
function serveWallet(wallet: Wallet, link: Link, o?: { origins?: string[] }): () => void  // answers requests; sets GrantRequest.origin from the event
function popupLink(url: string): () => Promise<Link>            // window.open; posts with targetOrigin new URL(url).origin; accepts only that origin; resolves on 'ready'
function openerLink(): Link                                     // the wallet page's end: window.opener; origin = event.origin
function memoryLinks(clientOrigin: string, walletOrigin: string): { client: Link; wallet: Link }  // tests
```
Replies are matched by `id`; a pending call rejects `WalletError('unavailable')` when `link.closed()` turns true
(poll every 250 ms) or on `close()`. `serveWallet` ignores messages from origins outside `o.origins` (when set) and
anything `parseRequest` rejects; it maps a thrown `WalletError` to `{ ok: false, code }`, anything else to
`unavailable`. Grants are referenced over the wire by an id the serving end assigns.

- [ ] **Step 1:** `window.test.ts`: `conformance('window', …)` over `memoryLinks` → `serveWallet(memoryWallet().wallet)`;
  plus: a message from another origin gets no reply; a reply from another origin is ignored by the client; closing
  the link mid-`grant` rejects `unavailable` within 1 s; `GrantRequest.origin` seen by the wallet is the client's
  origin even when the request claims another.
- [ ] **Step 2: Run** `cd packages/wallet-window && bun test test/window.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `popupLink`/`openerLink` are browser-only and untested here (exercised by the browser check).
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(wallet-window): Wallet over postMessage and the serving end`

### Task 4: Workspace on `Wallet`

**Files:**
- Modify: `packages/workspace/package.json` (depend on `@mychain/signer`), `packages/workspace/src/workspace.ts`,
  `packages/workspace/src/actions.ts`, `packages/workspace/src/index.ts` (exports)
- Delete: `packages/keys/src/signer.ts` (and its export in `packages/keys/src/index.ts`)
- Test: `packages/workspace/test/actions.test.ts` (rewrite), `packages/workspace/test/identity.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2 (`Wallet`, `Grant`, `WalletError`, `localWallet`, `memoryWallet` in tests).
- Produces:
```ts
type Options = { workerUrl; keys: KeyStore /* the app's own key: o.me */; me; storage; wasm; followerStore?; wallet: Wallet }
eligible(id: string, contract: Address, action: string): Promise<Address[]>   // now: the chain's `me` members
addKey(id: string, raw: string, name: string, wallet?: Wallet): Promise<void>
removeKey(id: string, key: Address, wallet?: Wallet): Promise<void>
approveSession(id: string, a: { key; origin; expiry; chainWrite; grants: SessionGrant[] }, wallet?: Wallet): Promise<void>
revokeSession(id: string, key: Address, wallet?: Wallet): Promise<void>
sessionGrant(id: string, contract: Address, purpose: string, origin: string, wallet?: Wallet): Promise<Grant>
type SessionGrant = { target: Address; read: boolean; write: boolean }   // renamed from the local `Grant`
// pendingAction/checkSignature stay (internal + the manual wallet); identity actions no longer return a PendingAction; submitSigned is removed
```
The private `act(id, purpose, x, role?, wallet = this.o.wallet)`:
1. `keys = await eligible(id, x.to, fn)`; the grant comes from a per-(wallet, chain, contract) cache or
   `wallet.grant({ chain: id, chainId, salt, contract: x.to, functions: [selector], purpose, keys })`, with
   `chainId`/`salt` from `x.to`'s `eip712Domain()`.
2. If `grant.key.address` is not in `keys`: throw `This wallet's key isn't one this chain allows for <purpose>.`
3. Simulate as `grant.key.address` (and `role` as `o.me`), build the Action, `grant.signer().sign({ kind: 'typed', typedData }, purpose)`.
4. Send `act` (and `role`) from `o.me` in one submit.
5. A `WalletError('revoked' | 'not-found')` from `sign` on a cached grant: drop it, ask once more; a second failure throws.

The plan-31 restriction ("Sign with a key this browser holds on this chain.") goes: `role` always goes from `o.me`
in the same submit, and its simulation catches a chain whose admin isn't `o.me`.
`sessionGrant`: `wallet.grant({…, contract, session: v.sessions, keys: eligible(…)})`; if `mode === 'session'`, sign
the `Session.approve` Action from the Global Constraints through that grant and send it; return the grant.

- [ ] **Step 1:** `actions.test.ts`, against a local test chain with identity (as today's file sets up):
  - with `localWallet` over the test key store (policy `auto`): `addKey` lands and the `Acted` signer is the wallet's key;
  - `memoryWallet` whose key isn't in `me` → rejects with the exact copy; the chain's tx count is unchanged;
  - a wallet that denies → rejects `denied`; nothing sent;
  - a cached grant then revoked → the next `addKey` asks for a new grant once (a counting wallet sees 2 `grant` calls);
  - `sessionGrant` with a session-mode wallet → `sessions()` lists `o.me` for the site, with a grant on the contract.

  `identity.test.ts`: update callers from `by` to `wallet`; drop the "Sign with a key this browser holds" case.
- [ ] **Step 2: Run** `cd packages/workspace && bun test test/actions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; delete `keys/src/signer.ts`.
- [ ] **Step 4: Run** `actions.test.ts`, `identity.test.ts`, `calls.test.ts`, each alone. Expected: PASS.
- [ ] **Step 5: Commit** `feat(workspace): identity actions through a Wallet grant; eligible(); sessionGrant`

### Task 5: The app chooses a wallet

**Files:**
- Create: `packages/app/src/wallets/wallets.ts` (the setting and the three wallets), `packages/app/src/wallets/WalletPrompt.tsx`
  (choose-key and paste dialogs for the manual wallet), `packages/app/src/wallets/WalletSetting.tsx`
- Modify: `packages/app/package.json`, `src/state.tsx`, `src/App.tsx`, `src/identity/IdentityCard.tsx`,
  `src/identity/SessionsCard.tsx`, `src/identity/SignDialog.tsx`, `src/chains/ChainDetail.tsx`, `src/approve/*` (ApprovePage)
- Test: `packages/app/test/wallets.test.ts`, `packages/app/test/sign.test.tsx`, `identity.test.tsx`, `approve.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
```ts
type WalletChoice = { kind: 'browser' } | { kind: 'window'; url: string } | { kind: 'manual' }
function loadChoice(): WalletChoice; function saveChoice(c: WalletChoice): void   // localStorage 'mychain.wallet', try/catch; default browser
function browserWallet(keys: KeyStore, confirm: LocalPolicy['confirm']): Wallet  // localWallet over the app's key store; decide: first held eligible key, mode wallet, policy auto
function manualWallet(ui: { choose(r: GrantRequest): Promise<Address | undefined>; paste(key: Address, p: Payload, purpose: string): Promise<Hex | undefined> }): Wallet
function walletFor(c: WalletChoice, deps): Wallet   // window → windowWallet(popupLink(c.url))
```
- **Claude's call (changes spec call 3):** the "This browser" wallet is `localWallet` over the **app's own key store**
  (`o.me`, imported keys), not a separate one. A separate store would hide an imported `ROOT_ADMIN_KEY` from the
  wallet, and the app's key is in `me` anyway (spec: "stays in `me` for now"). Separate storage comes free with
  window wallets (their own origin).
- `manualWallet`: `grant` calls `choose` (the chain's `r.keys`, today's "Sign with" list; `undefined` → `denied`);
  `sign` calls `paste`, which shows `SignDialog` (JSON with `EIP712Domain`, Copy, the `cast` and `bun` scripts,
  paste field) and returns the pasted signature only once it recovers to the key; `undefined` → `denied`.
- Remove `SignWith`, `signers`, `useSign`, `settle`, `isPending` and the cards' `by`/`signers`/`groupAdmin`/
  `onSubmitSigned` props; card callbacks return `Promise<void>`. The wallet setting sits in the identity card's
  header: `Wallet: This browser ▾ / Wallet at a URL… / Copy and paste`.
- ApprovePage passes `browserWallet(…)` explicitly (it keeps signing with this browser's key).

- [ ] **Step 1:** `wallets.test.ts`: `loadChoice` defaults to browser and survives a throwing `localStorage`;
  `conformance('manual', …)` with `choose`/`paste` driven by `answer` (paste signs with the held key);
  `conformance('browser', …)` over a test key store. `sign.test.tsx`: the dialog still renders the JSON, both
  scripts and refuses a signature from another key (existing cases, now via `paste`). `identity.test.tsx` and
  `approve.test.tsx`: updated props; ApprovePage still approves with this browser's key.
- [ ] **Step 2: Run** `cd packages/app && bun test test/wallets.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** each of `wallets`, `sign`, `identity`, `approve`, `chains` alone, then `bun run build`. Expected: PASS, build succeeds.
- [ ] **Step 5: Commit** `feat(app): choose a wallet (this browser, a wallet at a URL, copy and paste)`

### Task 6: The simple browser wallet (`examples/simple-wallet`)

**Files:**
- Create: `examples/simple-wallet/index.html`, `main.ts`, `serve.ts`, `README.md`, `main.test.ts`

**Interfaces:**
- Consumes: Task 2 (`localWallet`), Task 3 (`serveWallet`, `openerLink`), `@evmb/keys` (`BrowserKeyStore`).
- Produces: a page on **5181** (`bun examples/simple-wallet/serve.ts`, built like `examples/welive/serve.ts`):
  a key list (Generate, Import a private key), and for each grant or sign request a card showing origin, purpose,
  chain, contract, function selector(s) and mode, with Approve / Deny; on a grant, a choice of key (among held
  `keys`), mode (`wallet` / `session`) and policy (`auto` / `confirm`). Its storage is its own origin's.
  `describe(r: GrantRequest | { payload: Payload; purpose: string }): string[]`, the lines a card shows, exported for the test.

- [ ] **Step 1:** `main.test.ts`: `describe` of a grant lists origin, purpose, `chain`, contract and each selector; of a
  sign request, the Action's inner selector and deadline.
- [ ] **Step 2: Run** `bun test examples/simple-wallet/main.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test. Expected: PASS. Run `bun examples/simple-wallet/serve.ts` briefly to confirm it builds and listens on 5181, then stop it.
- [ ] **Step 5: Commit** `feat(examples): a simple browser wallet on 5181`

### Task 7: Docs, risks, board

**Files:** `docs/adr/decisions.md` (ADR-0030: wallet → grant → signer; wallets sign typed data only; the app's key
signs requests and transactions; `eligible()` as the seam to the chain policy), `docs/risks/risks.md` (R96 grant scope
too coarse; R97 popup blockers / storage partitioning; ratings proposed, left for Aaron), `docs/board/board.md`
(card t-164 in Doing with the spec's browser check unticked; a card t-165 in To do: plan 33, welive.here serves
`mychain-wallet/1`), `docs/architecture.md` (roadmap: step 1 now covers the Signer seam as wallet/grant/signer; the
chain policy as Aaron's model, next), `packages/app/README.md`.

- [ ] **Step 1:** Write them; follow the existing entries' format; confirm ids are free.
- [ ] **Step 2: Commit** `docs: plan 32 wallets, grants and signers (ADR-0030, risks, board)`
