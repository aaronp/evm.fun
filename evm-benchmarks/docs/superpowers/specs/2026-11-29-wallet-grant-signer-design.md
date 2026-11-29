# Wallets, grants and signers: one signing seam, published on its own — design

Date: 2026-11-29 · Status: draft for approval
Background: the critical review of 2026-11-29 (signing API section), [`docs/architecture.md`](../../architecture.md)
(roadmap steps 1, 3, 6), plan 31 ([`2026-11-28-signed-actions-design.md`](2026-11-28-signed-actions-design.md)).

## Intent

mychain.dev will do a lot of signing across a suite of contracts. How a signature is asked for, who decides which
key signs, and when the user is prompted must be one clear concept that any wallet can implement, so welive.here,
a simple browser wallet and (next phase) MetaMask are interchangeable. mychain is moving towards separately scoped
packages, each tested and publishable alone and composed in an app layer; the signer is the first.

## Goals

- **`@mychain/signer`**: a minimal, dependency-light package with the wallet/grant/signer types, the cross-origin
  wire protocol, a scope check, and a conformance test suite every wallet runs.
- **Grants (Aaron's concept).** An app never asks a wallet for "a signature". It asks for a **grant** with
  context (chain, contract, purpose); the wallet returns a `Grant`; a grant returns a minimal `Signer`. This models:
  1. a wallet holding several key groups (profile, identity, social keys, or one key for everything): **the wallet
     picks the key** for a grant, not the app;
  2. per-contract trust: some grants sign without a prompt (contacts), others need an unlock each time (finance).
- **Two ways to fulfil a grant (agreed):** `wallet` (the wallet signs each request, silently or with a prompt) or
  `session` (the wallet signs one `Session.approve` for the app's own key, scoped to the contract; the app then
  signs alone, visibly and revocably on chain, with the wallet closed). The wallet chooses.
- **Wallets sign typed data only** (EIP-712): signed actions and `Session.approve`. The app's own key (`o.me`,
  never a wallet's) signs worker requests and transactions, and relays signed actions (anyone may submit).
- **Three implementations now:** `@mychain/wallet-local` (today's test wallet: generate, import), `@mychain/wallet-window`
  (a Wallet over `postMessage` to another origin, plus the serving end), and a **simple browser wallet** example
  (wallet-local served at its own origin through wallet-window). Then **welive.here** serves the same protocol.
- **The workspace and app depend only on `@mychain/signer`**; the app picks which wallet to plug in.

## Non-goals

- MetaMask / EIP-1193 (`@mychain/wallet-eip1193`): next phase. Its needs (distinct chain id per chain) are noted
  below, not built.
- Splitting the other `@evmb/*` packages, a distinct chain id per chain, `me` as admin on every chain, ChainAccess
  and Profile accepting signed actions: later steps of the review.
- Wallets signing transactions or worker requests.
- Publishing to npm. Packages are made publishable (exports, `dist`, own tests); publishing is Aaron's call.

## Anti-goals

- **Purpose not bound to bytes.** A grant's scope must bind what gets signed: the wallet refuses a payload whose
  domain (chain id, `verifyingContract`, salt) or function is outside the grant, so an app can't state one purpose
  and get another call signed (closes most of R95).
- **mychain depending on a particular wallet.** `workspace` and `app` never import welive.here or a wallet package's
  internals; welive.here imports only `@mychain/signer` (types, protocol).
- **A private key leaving its wallet**, or crossing `postMessage`.
- **Two names for one idea.** The wallet `Grant`'s scope uses the same shape as the on-chain `Session` grants
  (`target`, write); the key store's unlock type, today also named `Grant` (`packages/keys/src/types.ts:8`), is
  renamed (**Claude's call:** `Unlocked`).

## Constraints

- secp256k1, EIP-712, 65-byte r‖s‖v signatures (OZ refuses 64-byte compact ones).
- Interfaces borrow from welive.here's `@welive.here/keys` (`keys-core/src/interfaces.ts`, `data.ts`) as reference:
  `KeyInfo`, `Payload`, `Signature`. Not imported.
- Publishable shape as `@welive.here/keys`: `exports` with a `bun` condition to `src`, `default` to `dist`, `files`.
- Local only; no deploys. welive.here changes stay in its own repo (cloned at `evm-benchmarks/welive.here`), never
  pushed; new public names there need Aaron's agreement (its AGENTS.md), listed below.
- Tests one file at a time; no servers on 5173/5174/8080.

## Approaches

- **A. Small core package, a package per wallet (chosen).** `@mychain/signer` holds types, protocol, scope check and
  the conformance suite; each wallet is its own package tested against that suite. Four packages to start.
- **B. One package with interface and all adapters.** Fewer packages, but every consumer (welive.here included)
  pulls viem/noble/MetaMask code for types; against "publish and test individually".
- **C. Interface only; adapters inside workspace/app.** Quickest, but couples adapters to mychain internals.

## Design

### `@mychain/signer` (`packages/signer`)

```ts
type KeyInfo = { address: Address; label?: string; group?: string }           // group: "profile", "finance"… (wallet's own names)
type Scope = { chain: string; chainId: number; salt?: Hex; contract: Address; functions?: Hex[] }  // chain: mychain's chain id; functions: selectors
type GrantRequest = Scope & { purpose: string; keys: Address[]; origin?: string }  // keys: those that qualify (see eligible); origin: filled in by the transport
type Payload = { kind: 'typed'; typedData: TypedDataJson }                    // JSON-safe (numbers, not bigints); 'message' reserved
interface Wallet {
  keys(): Promise<KeyInfo[]>
  grant(r: GrantRequest): Promise<Grant>                                      // may prompt; rejects with WalletError
}
interface Grant {
  readonly key: KeyInfo; readonly scope: Scope; readonly mode: 'wallet' | 'session'
  signer(): Signer
  revoke(): Promise<void>
}
interface Signer { readonly key: KeyInfo; sign(p: Payload, purpose: string): Promise<Hex> }  // 65 bytes
class WalletError extends Error { code: 'denied' | 'not-found' | 'out-of-scope' | 'revoked' | 'unavailable' }
```

- `inScope(scope, payload)`: the domain's `chainId`, `verifyingContract` and `salt` match; when `functions` is set,
  the action's inner call selector (first 4 bytes of `message.data`) is one of them. For a `session` grant the
  payload is `Session.approve` on the chain's Session, and `inScope` checks the approved target is `scope.contract`.
- **Conformance suite** (`@mychain/signer/conformance`): `conformance(name, makeWallet, drive)` registers `bun:test`
  cases every wallet must pass: lists keys; a grant returns a signer whose signature recovers to `grant.key`; an
  out-of-scope payload rejects `out-of-scope` and signs nothing; after `revoke` signing rejects `revoked`; a denial
  rejects `denied`; signatures are 65 bytes. `drive` lets a test answer the wallet's prompts.
- **Window protocol** (`@mychain/signer/protocol`): versioned messages `mychain-wallet/1`:
  `ready`, `keys`, `grant`, `sign`, `revoke`, each with an `id`, replies `ok`/`error {code}`. The serving end takes
  `event.origin` from the browser (as `evmb:session-request` does); the client never states its origin. No
  dependencies beyond viem's types and `recoverTypedDataAddress` for the suite. It coexists with
  `evmb:session-request` (a site asking mychain to approve a session), which is unchanged: different direction,
  different job.
- **Which key signs.** The wallet picks, from `GrantRequest.keys`; a wallet holding none of them rejects
  `not-found`. The workspace refuses a grant whose key isn't in that list:
  `This wallet's key isn't one this chain allows for <purpose>.`

### Wallets

- **`@mychain/wallet-local`**: a `Wallet` over any `KeyStore` (`packages/keys`). In the app, "This browser" is
  wallet-local over the app's own key store (**Claude's call**, revised in planning: a separate store would hide an
  imported `ROOT_ADMIN_KEY`, and the app's key is in `me` for now anyway); a window wallet has its own origin's storage. Grants are remembered
  per (origin, scope) in the key store's storage; the policy is per grant: `auto` (sign without prompting once
  unlocked) or `confirm` (call the app-supplied `prompt(request)`), chosen when granting. Keeps generate/import.
- **`@mychain/wallet-window`**: `windowWallet({ url, popup | iframe })`: a `Wallet` that opens the other origin and
  speaks the protocol; and `serveWallet(wallet, { origins? })` for the wallet's own page: answers the protocol,
  checks `event.origin`, shows its own consent (purpose, origin, chain, contract, decoded function).
- **Simple browser wallet** (`examples/simple-wallet`, served by Bun on **5181**): a page with a key list
  (generate/import), pending grants and sign requests, built on wallet-local + `serveWallet`. It is what the browser
  check and the conformance suite's window run use.
- **welive.here** (its repo, a second plan): a `/wallet` page calling `serveWallet` over its own `Wallet`
  implementation (keys from its ledger, signing via `withSecret` with an EIP-712 signer giving 65 bytes, consent with
  its passkey unlock). New public names for Aaron to agree: the `/wallet` route, a `@welive.here/wallet` module, and
  a dependency on `@mychain/signer`.

### Consumers

- **`eligible(chain, contract, action): Promise<Address[]>`** (workspace, the seam to the identity model): the keys
  allowed to sign `action` on `contract`. **For now** it returns the chain's `me` KeyGroup members (identity actions
  need a `me` member). When the chain policy lands (next design, below) it asks the policy instead; nothing else in
  this design changes.
- **`packages/workspace`**: `Options` takes `wallet: Wallet` instead of `keys` + `signer` for identity actions.
  `addKey`/`removeKey`/`approveSession`/`revokeSession` ask the wallet for a grant on the identity contract (cached
  per contract), sign the action, and submit `act` from `o.me`. `PendingAction` and `submitSigned` stay: they become
  the **manual wallet** (copy/paste is a `Wallet` whose `grant` lets the user choose among `GrantRequest.keys`, as
  "Sign with" does today, and whose `sign` shows the dialog and waits for the paste). Worker
  requests and transactions still use `o.me`'s key store: that is the app's key, not a wallet.
- **`packages/app`**: a wallet setting: this browser (wallet-local), a window wallet by URL (the simple wallet,
  welive.here), or manual. Plan 31's "Sign with" list becomes the chosen wallet's `keys()`; the wallet's grant picks
  the key.
- **Session-mode grants are for data contracts only** (contacts, KeyValueStore: contracts the worker admits through
  `ChainAccess.canCall`). A Session grant changes worker admission, not a contract's own checks, so identity actions
  (KeyGroup, Session: they require a `me` member via `_sender()`) are always `mode: 'wallet'`. When the wallet returns
  `mode: 'session'` for a data contract, it signs, once,
  `Session.approve(o.me, siteHash, expiry, false, [{ target: scope.contract, read: true, write: true }])` as a signed
  action, with `siteHash` = the app origin's hash (as the site approval popup does) and `expiry` from the wallet's
  grant policy (**Claude's call:** default 30 days); later writes to that contract go out signed by `o.me` alone.
  `Grant.revoke()` has the wallet sign `Session.revoke(o.me)`.
- **The app's key stays in `me` for now** (Aaron's choice of order: wallets first). Reads of a chain need a signed
  request from a key the chain allows, so the device key stays a `me` member as in plan 31. It leaves `me` with the
  chain policy design.
- **The site approval popup** (ApprovePage) keeps signing with `o.me`; out of scope.

### The chain policy (next design, Aaron's model, recorded here)

`me` is only a convention; a KeyGroup is a list of public keys and metadata. A **chain policy** contract says, per
contract and action (read, write, deploy, add key…), which KeyGroup(s) may act. One question, `allows(signer, target,
action)`, replaces ChainAccess roles, Session grants, `IAllows`, KeyGroup's `onlyMember` and the worker's TypeScript
gate. The Cloudflare worker is configured with a (chain, Onboarding contract) pair and asks the policy who may deploy
(no `ROOT_ADMIN`). The same question is answerable over HTTP or a direct read. KeyGroups are protected the same way:
a KeyGroup's policy names itself (self-governing) or an admin group (a moderator), which gives rotation. This
design's `eligible()` is where it plugs in.

### Next phase, noted only

`@mychain/wallet-eip1193` (borrowing welive.here's `Eip1193KeyStore`): grants are wallet-side policy; MetaMask
checks the typed data's chain id against its network, so it needs a distinct chain id per chain first.

## Risks

- **Grant scope too coarse.** A grant by contract alone lets an app call any function on it; `functions` narrows it
  but apps may not set it. The wallet's consent shows which.
- **Popup blockers / iframe storage partitioning** for window wallets: popups need a user gesture; partitioned
  iframe storage may hide the wallet's keys. Claude's call: popup first, iframe later.
- **Grants stored per origin in localStorage** can be cleared; the wallet then asks again (safe, annoying).

## Verifying

- `packages/signer`: unit tests for `inScope` and the protocol codec; the conformance suite itself tested against a
  trivial in-memory wallet.
- `packages/wallet-local`, `packages/wallet-window` (window end driven by a fake `postMessage` pair): run the
  conformance suite.
- `packages/workspace`: identity actions through a wallet (auto grant, confirm grant, denial, out-of-scope);
  session-mode grant; manual wallet.
- Each new package's tests pass on their own (`cd packages/<p> && bun test`).
- **Browser check:** fresh deploy; import `ROOT_ADMIN_KEY` and add this browser's own key to root (as plan 31). Run
  the simple wallet on 5181 and generate a key there; add that key to root's `me` (Add key, signed by the root key).
  In the app choose the simple wallet as the wallet; Remove the root key, consenting in the simple wallet's popup.
  The root key is gone, removed by a key the app never saw. Then the same with
  welive.here (second plan).

## Left to the builder

File layout inside each package, exact consent copy, grant cache keys, how `drive` answers prompts, the
simple wallet's look (plain, like `examples/welive`).
