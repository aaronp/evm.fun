# Wallets in the nav: key generators and key stores on wallets — design

Date: 2026-11-30 · Status: draft for approval · Project 1 of 3 (then: the Onboarding policy check on root; joining
a node to a deployed chain) · Entities: [`docs/architecture.md`](../../architecture.md#entities-the-source-of-truth)

## Intent

Aaron: generating and importing keys are **operations on a wallet**, not app actions in the profile menu, so the
same "Import" or "Generate" works for the built-in wallet, the simple wallet, and later MetaMask, welive.here or any
other. A top-level **Wallets** section lists the wallets the app registers at start and what each can do.

## Goals

- `@mychain/signer` gains `KeyGenerator` and `KeyStore`; a `Wallet` exposes them as optional read-only properties.
- Generation carries an **algorithm** (Aaron: "the interface carries it"); wallets list the ones they support.
- **Wallets stay minimal (Aaron):** require as little as possible, so Privy, MetaMask, welive.here and our own all
  fit. A wallet holds keys and signs; it stores no names or other metadata. A key's **name, algorithm and wallet id
  live in its KeyGroup entry on chain**: the contract tracks and manages that data.
- Import never passes a private key to the app: the wallet takes the secret on its own screen.
- A **Wallets** nav section: each wallet's keys, Generate / Import where offered, Connect for popup wallets.
- The profile menu loses Generate key and Import key…

## Non-goals

- Keys that sign in other algorithms (P-256 passkeys, Ed25519): contracts verify secp256k1 only. Backlog.
- A passkey-PRF `UnlockProvider` (the `UnlockRef` type already allows `'passkey-prf'`). Backlog.
- MetaMask and welive.here wallets (backlog 2 and 7); they fit by implementing these interfaces.
- Exporting or deleting keys.

## Anti-goals

- **The app learning a wallet's abilities from its id.** Abilities are the wallet's properties (or, for a popup
  wallet, its registration options).
- **A private key crossing to the app from another wallet.**
- **Two different things called `KeyStore`.**

## Constraints

- Plan 32/33/34 interfaces stand (`Wallet.keys()/grant()`, `createWallets`, `mychain-wallet/1`, wallet ids opaque).
- Local only; simple wallet on 5181 (`make wallet`); no servers on 5173/5174/8080 in tests.

## Approaches

- **A. A `capabilities()` method on `Wallet`** returning what it can do. Rejected by Aaron: one method describing
  others; the abilities aren't objects you can pass around.
- **B. Composed interfaces (chosen, Aaron):** `KeyGenerator` and `KeyStore`, exposed as `wallet.generator?` and
  `wallet.store?`. Each ability is its own small interface; a wallet without one simply lacks the property.
- **C. The app knows each wallet's abilities by id.** Branching on ids, ruled out since plan 33.

## Design

### Interfaces (`@mychain/signer`)

```ts
type KeyInfo = { address: Address; label?: string; group?: string }   // unchanged
interface KeyGenerator { readonly algorithms: string[]; generate(o: { algorithm: string }): Promise<KeyInfo> }
interface KeyStore { import(): Promise<KeyInfo> }   // the wallet takes the secret on its own screen
interface Wallet {
  keys(): Promise<KeyInfo[]>
  grant(r: GrantRequest): Promise<Grant>
  readonly generator?: KeyGenerator
  readonly store?: KeyStore
}
```

- `generate` with an algorithm not in `algorithms` → `WalletError('unavailable')`. A cancelled import screen →
  `WalletError('denied')`. Plan 32's copy mapping covers both.
- Both properties are optional; a wallet with neither is a complete wallet.
- The conformance suite gains: if `generator` exists, a generated key appears in `keys()`; if `store` exists, an
  imported key appears in `keys()`.

### The internal rename (Claude's call)

`@evmb/keys`'s `KeyStore` (`list`, `hasKey`, `resolve` → a signer) and `@mychain/wallet-local`'s `KeyStore` type (the
same shape) become **`KeyVault`**: holds encrypted keys and unlocks one to sign. `BrowserKeyStore` becomes
`BrowserKeyVault`. `@evmb/keys`'s own `KeyGenerator` (`generate(): Promise<Address>`) stays internal and is wrapped.
No behaviour change; `UnlockProvider` (passphrase today) still encrypts generated and imported keys.

### Each registered wallet

- **This browser** (`this-browser`): `generator` with `['secp256k1']` over the vault's generate; `store.import` opens
  the existing import dialog (now this wallet's own screen; `localWallet` takes it as an `importUi` callback) and
  calls the vault's `importKey`. Generated and imported keys are encrypted by the vault's UnlockProvider.
- **Simple wallet** (`simple-wallet`, popup): `windowWallet(open, { generator: ['secp256k1'], store: true })`; the
  registration declares what it offers (setup, not a test on the id). `mychain-wallet/1` gains `generate` and
  `import` requests; `serveWallet` relays them to the served wallet's `generator`/`store` (answering `unavailable`
  when it has none). The simple wallet's page implements both with its existing generate and import forms.
- **Copy and paste** (`manual`): neither.

### The Wallets section (`packages/app`)

```
Wallets │ This browser                          [Generate ▾ secp256k1] [Import…]
────────┤  Key        Algorithm   Name        In key groups (this chain)
This    │  0x12…ab    secp256k1   laptop      me, team
browser │  0x34…cd    —           —           —
Simple  │
wallet  │ Simple wallet  (popup)                              [Connect]
Copy &  │   → after Connect: its keys, Generate / Import as it offers
paste   │
```

- A top-level nav item **Wallets** beside Contacts, Chains, Contracts; a list of registered wallets
  (`wallets.list()`), and the selected one's detail.
- **Keys:** `wallet.keys()`; for a popup wallet, only after **Connect** (the popup opens in the click, primed as
  today). Columns: key, then **from the selected chain's KeyGroup entries** for that key (plan 34's `keyGroups`):
  algorithm, name and the key groups listing it (`—` when no group lists it; key only when no chain is selected).
  A key's name is given when it is added to a key group (Add key, New key group), as today.
- **Generate** (algorithm picker from `generator.algorithms`) and **Import…**, shown only when the wallet has
  `generator` / `store`. Popup wallets prime in the click. After either, the key list re-reads.
- Plan 33/34's Wallets card on the chain page stays as the per-chain summary, linking to this section.
- **Profile menu:** keeps choosing "You" (This browser's keys), Walkthroughs, Lock; Generate key and Import key… go.
- **Other entry points (Claude's call):** the You contact's Generate key / Import key… buttons become one link,
  "Manage keys in Wallets → This browser". The first-run key (generated silently when none is held, so the app can
  read) stays.
- **A new This browser key becomes "You", as today (Claude's call):** `browserWallet` takes an `onAdded(address)`
  hook the app uses to switch to it and refresh `held`; "Root moves to a wallet" relies on the imported ROOT key
  becoming the app's key. Other wallets' new keys don't change "You".
- **Connect survives a switch (Claude's call):** `appWallets` is built once, not per `me`; `browserWallet` reads the
  preferred key through a getter, so switching "You" doesn't drop a connected popup wallet.
- Walkthrough "Root moves to a wallet" step 1 reads "Wallets → This browser → Import…".

## Backlog (new cards)

1. Passkey-PRF `UnlockProvider` (unlock and encrypt keys with a passkey).
2. Keys in other algorithms that sign chain actions (P-256 verification in contracts).

## Verifying

- signer: conformance for `generator`/`store`; `memoryWallet` gains both for tests.
- wallet-local: generate and import through the vault; `unavailable` for an unknown algorithm.
- wallet-window: `generate`/`import` relayed; a served wallet without them answers `unavailable`; registration
  options decide the client's properties.
- app: the Wallets view's rows (algorithm, key groups) as pure view functions; buttons follow the properties.
- **Browser check:** generate and import in This browser and in the simple wallet from the Wallets section; the
  imported ROOT key works for "Root moves to a wallet".

## Left to the builder

The Wallets section's look (follow the Contacts / Chains list-and-detail layout), copy, file layout.
