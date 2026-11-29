# Wallets by id, deploy codes from a wallet, and a walkthrough: the steel thread — design

Date: 2026-11-29 · Status: draft for approval
Background: plan 32 ([`2026-11-29-wallet-grant-signer-design.md`](2026-11-29-wallet-grant-signer-design.md)),
[`docs/architecture.md`](../../architecture.md), the benchmarks wizard (`packages/web/src/walkthrough`).

## Intent

A steel thread to iterate on: one end-to-end path that shows mychain.dev only knows public keys and asks *some*
wallet to sign. Root's admin identity, including issuing deploy codes, moves from an imported ROOT key to the simple
demo wallet, guided and checked by a walkthrough in the mychain app. Later walkthroughs show the same with
welive.here as a library wallet and an eyam-style app; they are backlog here.

## Goals

- **Wallets by id (Aaron's model).** The app registers implementations under opaque ids,
  `wallets.register(id, impl)`, and looks them up, `wallets.get(id)` → found (a `Wallet`) or not found. An id carries
  no meaning ("metamask", "simple-wallet", "imported"). How a wallet signs (iframe/popup message, imported library,
  later a phone) is invisible to the app.
- **Each key records its wallet id** as metadata in its KeyGroup, so the app knows which wallet to ask for it.
- **Users pick a wallet when they add a key**; importing a private key quietly uses the built-in wallet
  (`this-browser`).
- **Deploy codes from a wallet (Aaron's choice: keys and codes).** `Onboarding.issue`/`revoke` accept signed actions,
  so a wallet key in root's `me` issues codes.
- **A walkthrough in the mychain app** (approach B: app-local, modelled on the benchmarks wizard) with one
  walkthrough, *Root moves to a wallet*, each step checked against the chain.
- **A prioritised backlog** for everything else (below), as board cards.

## Non-goals

- Full-page redirect flows (Aaron: "we may never need that").
- Encrypting the request to the key's public key, phone/QR wallets, welive.here, MetaMask (backlog).
- Removing `ROOT_ADMIN` or the code rules in favour of the chain policy (backlog).
- Sharing the benchmarks wizard engine (backlog).

## Anti-goals

- **The app branching on how a wallet signs.** Every wallet is reached through `wallets.get(id)` and the plan-32
  `Wallet` interface; no `if (id === 'simple-wallet')` in the app or workspace.
- **Meaning in ids.** No prefixes or URLs parsed out of a wallet id; a window wallet's URL lives in its registration.
- **A walkthrough that passes without the thing happening.** Every step's check reads chain state.

## Constraints

- Plan 32's interfaces stand (`Wallet`, `Grant`, `Signer`, `inScope`, `mychain-wallet/1`, the conformance suite).
- Fresh local deploy (`make clear-local`, `make dev-services`): Onboarding's constructor changes.
- Local only; no servers on 5173/5174/8080 in tests; simple wallet on 5181.

## Approaches

- **A. Extract the benchmarks wizard engine into a shared package.** Most reuse, but its step types and checks are
  tied to swaps/orders/pools; a refactor of benchmarks first.
- **B. An app-local walkthrough modelled on the benchmarks one (chosen).** Walkthroughs as data (steps with checks), a
  ribbon over the real pages, `?auto=`; step types for this domain. Merging engines is backlog.
- **C. A scripted e2e test now, the wizard later.** Fastest proof, not the demonstration.

## Design

### The wallet registry (`@mychain/signer`)

```ts
type Found = { ok: true; wallet: Wallet } | { ok: false; reason: 'not-found' }
interface Wallets { register(id: string, wallet: Wallet, label?: string): void; get(id: string): Found; list(): { id: string; label: string }[] }
function createWallets(): Wallets
```

An instance per app (**Claude's call**: an instance, not a global, so tests and apps don't share registrations). The
app registers at start: `this-browser` (plan 32's browser wallet over the app's own key store: keys it generates and
keys imported from a private key), `manual` (copy and paste), and `simple-wallet` (the window wallet at
`http://localhost:5181`). **Claude's call** (after the builder check): one built-in wallet for generated and imported
keys rather than a separate `imported` one. Root's first key is recorded by setup with an empty wallet id, KeyGroup
can't update a key's metadata, and an empty id falls back to `this-browser`; a separate store would leave the
imported ROOT key unreachable.

### The key's wallet id

- Stored in the KeyGroup key's existing `signingUrl` field (**Claude's call**: no contract change; renaming the field
  is backlog). The workspace's `KeyView` gains `walletId` read from it; an empty one means "no wallet recorded".
- Keys with no wallet id (old keys, root's first key from setup) use the app's **default wallet**: `this-browser`.

### Which wallet signs an action

- The workspace's `Options` takes `wallets: Wallets` (replacing plan 32's single `wallet`) and `defaultWallet: string`.
- An identity action takes `walletId?: string` (the app's "Sign with" choice). The workspace narrows `eligible()` to
  the keys whose wallet id (or the default, when empty) is that id, gets the wallet with `wallets.get`, and asks it
  for a grant over those keys, as plan 32 does. Not found → `No wallet "<id>" is set up in this app.`; no eligible key
  with that wallet → `No key on this chain is held by <label>.`; nothing sent either way.
- **"Sign with"** in the app lists the registered wallets that hold at least one eligible key (by metadata); default:
  the first, preferring `this-browser`. It replaces plan 32's app-wide wallet setting.

### Adding and importing keys

- **Add key** offers the registered wallets. Choosing one asks it for its `keys()` (a window wallet opens its popup)
  and lets the user pick one, or paste an address; the key is added with that wallet id.
- **Import a private key** (the app's key page) works as today: it goes into the app's key store, so `this-browser`
  holds it, and it becomes this app's key (`me`) as today.
- **Generated keys** (this device's key) are in `this-browser` too.

### Deploy codes from a wallet

- `Onboarding` extends `SignedActions` (constructor gains the salt; every caller passes a random one, as KeyGroup and
  Session do). `onlyIssuer` and `issue`'s recorded issuer use `_sender()`. `redeem` is unchanged (anyone).
- The workspace's `issueCode`/`revokeCode` go through the same grant path as identity actions (`eligible` = root's
  `me` members, since root's `me` is Onboarding's issuers), submitting `act` from `o.me`.

### The walkthrough (`packages/app`)

- **Engine** (`src/walkthrough/`): a walkthrough is `{ id, title, summary, steps }`; a step is
  `{ id, title, text, route?, check }`. A ribbon above the page shows the steps, the current one's text and check,
  Next/Back; `?auto=5s` presses Next after the delay once the check passes. Checks are async functions over the
  workspace returning pass/fail with a reason. A step that needs the wallet's own page says "Approve in <label>" and
  waits for its check.
- **Walkthrough "Root moves to a wallet"** (on a fresh deploy):
  1. *Import the ROOT key*: check: `this-browser` holds a key that root's `me` lists (reads root's `me` and the
     wallet's `keys()`; fails until the import).
  2. *Add this browser's own key to root, signed by the ROOT key*: check: root's `me` lists this browser's generated
     key with wallet id `this-browser`. The app's key (`me`) then switches to it, so the app can still read root
     after step 5 (reads need a key root allows; the app's key stays in `me` for now, as plan 32 decided).
  3. *Connect the simple wallet and add one of its keys to root, signed by the ROOT key*: check: root's `me` lists
     a key with wallet id `simple-wallet`.
  4. *Issue a deploy code, signed by the simple wallet*: check: the newest code's issuer is that key.
  5. *Remove the ROOT key, signed by the simple wallet*: check: root's `me` no longer lists it.
  6. *Redeem the code and create a chain*: check: the chain exists and its grant names that code.
- Reached from a **Walkthroughs** entry in the app's menu; one walkthrough for now.

## Backlog (prioritised; board cards)

1. Bind session-mode `approve`'s `key` and `siteHash` to the grant (plan 32 parked; before any session grants over a window).
2. Use case (b): welive.here as a library wallet (it imports mychain.dev, its own modals, "don't ask me again"); a walkthrough.
3. Use case (c): an eyam-style app using both; a walkthrough.
4. On-chain `Session.revoke` when a session grant is revoked (R98).
5. The request encrypted to the key's public key (ECIES), and the public key in key metadata.
6. Phone wallets: QR code and a relay for the reply; other channels (text, email).
7. MetaMask wallet (EIP-1193), after a distinct chain id per chain.
8. The chain policy: replace `ROOT_ADMIN` and Onboarding's code rules (roadmap step 2).
9. Signing preferences held on chain (per key, per contract: ask / don't ask).
10. Share one walkthrough engine between benchmarks and the app.
11. Package split and publishing (roadmap step 6).
12. Rename KeyGroup's `signingUrl` to `walletId`, and let a key's metadata be updated.
13. The app's own key leaves `me` (reader or session role), with the chain policy.

## Risks

- **Wallet ids are app-local names.** Another app reading the same KeyGroup may not have registered `simple-wallet`;
  it gets "not found" and falls back to asking the user (manual). Acceptable; a shared naming convention is backlog.
- **Walkthrough auto mode stalls on wallet steps** (the wallet page needs a human). Auto resumes once the check passes.

## Verifying

- Contracts: Onboarding `act` by a `me` member issues and revokes; a non-member's signature is refused; direct calls
  still work; `redeem` unchanged.
- signer: `createWallets` register/get/list; not found.
- workspace: an action routed to a wallet by id; not-found and no-key refusals send nothing; a key added records its
  wallet id; `issueCode` via a wallet grant.
- app: walkthrough engine (steps advance only on a passing check; auto), "Sign with" lists only wallets holding an
  eligible key, Add key records the chosen wallet id, import uses `this-browser`.
- **Browser check:** run the walkthrough end to end on a fresh deploy with the simple wallet on 5181.

## Left to the builder

The ribbon's look (follow the benchmarks ribbon), exact copy, check wording, file layout.
