# Plan 36: Wallets in the nav — key generators and key stores — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generating and importing keys become operations a wallet offers (`wallet.generator?`, `wallet.store?`),
shown in a top-level Wallets section, with the profile menu's Generate / Import removed.

**Architecture:** `@mychain/signer` gains two tiny optional interfaces on `Wallet`. The internal `KeyStore`
(`@evmb/keys`, `wallet-local`) is renamed `KeyVault` first. `localWallet` exposes them over a vault; the popup
protocol relays them (`windowWallet` declares them from its registration options). The app adds a Wallets nav
section reading key metadata from the selected chain's KeyGroup entries.

**Tech Stack:** Bun, TypeScript, viem 2.58, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-wallets-nav-key-generators-stores-design.md`](../specs/2026-11-30-wallets-nav-key-generators-stores-design.md)

## Global Constraints

- `interface KeyGenerator { readonly algorithms: string[]; generate(o: { algorithm: string }): Promise<KeyInfo> }` · `interface KeyStore { import(): Promise<KeyInfo> }` · `Wallet` gains `readonly generator?: KeyGenerator; readonly store?: KeyStore`. `KeyInfo` unchanged. A wallet with neither is complete.
- Wallets store no metadata; a key's name, algorithm and wallet id come from KeyGroup entries on chain.
- `generate` with an algorithm not in `algorithms` → `WalletError('unavailable')`; a cancelled import screen → `WalletError('denied')`.
- Import never sends a private key to the app from another wallet; the wallet takes the secret on its own screen.
- Rename: internal `KeyStore` → `KeyVault`, `BrowserKeyStore` → `BrowserKeyVault` (`@evmb/keys`, `@mychain/wallet-local`, and every importer). No behaviour change.
- Protocol `mychain-wallet/1` ops added: `{ op: 'generate'; algorithm: string }`, `{ op: 'import' }`; results are `KeyInfo`.
- Registrations: This browser `generator: ['secp256k1']` + `store`; Simple wallet `windowWallet(open, { generator: ['secp256k1'], store: true })`; Copy and paste neither. No branching on wallet ids.
- Nav section `'wallets'` labelled **Wallets**. Profile menu keeps "You" choice, Walkthroughs, Lock. The You contact's Generate / Import become one link `Manage keys in Wallets → This browser`.
- A new This browser key becomes "You" (via an `onAdded` hook); `appWallets` built once, not per `me`.
- Local only; `make wallet` on 5181; no servers on 5173/5174/8080 in tests. Tests one file at a time (`cd packages/<p> && bun test <file>`). Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, `.run/`, root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`, `welive.here/`.

## Review Focus

1. Import cancelled in the wallet's own screen (dialog closed, popup closed) → `denied`, nothing added, the app shows copy, not a raw error (Tasks 3, 4, 5).
2. A popup wallet registered with `store: true` whose page doesn't serve import → `unavailable` copy, not a hang (Task 4).
3. Generating in This browser while a popup wallet is connected → "You" switches and the popup stays connected (Task 5).
4. Importing a key This browser already holds → the same key, no duplicate, no error (Task 3).
5. A key held by a wallet but in no key group on the selected chain → its row shows the address and `—`, no error (Task 5).

---

### Task 1: Rename the internal KeyStore to KeyVault

**Files:** `packages/keys/src/types.ts`, `browserKeyStore.ts` → `browserKeyVault.ts`, `index.ts`; `packages/keys/test/keys.test.ts`; `packages/wallet-local/src/index.ts`, `test/local.test.ts`; `packages/workspace/src/workspace.ts` and the workspace tests importing it; `packages/app/src/state.tsx`, `keys/UnlockDialog.tsx`, `wallets/wallets.ts`; `examples/simple-wallet/main.ts`; `packages/workspace/scripts/e2e-onboarding.ts`.

- [ ] **Step 1:** Rename the types and class (`KeyStore` → `KeyVault`, `BrowserKeyStore` → `BrowserKeyVault`, file `browserKeyVault.ts`) and every import; no other change. `grep -rn "KeyStore" packages examples --include=*.ts --include=*.tsx` (excluding node_modules) returns nothing.
- [ ] **Step 2:** Run `keys.test.ts`, `local.test.ts`, then the workspace tests that imported it one at a time, and `bun run build` in packages/app → all PASS as before.
- [ ] **Step 3: Commit** `refactor: the internal key store is a KeyVault`.

### Task 2: Signer: KeyGenerator, KeyStore, protocol ops, conformance

**Files:**
- Modify: `packages/signer/src/types.ts`, `protocol.ts`, `conformance.ts`, `memory.ts`, `index.ts`
- Test: `packages/signer/test/conformance.test.ts`, `protocol.test.ts`

**Interfaces:**
- Produces: `KeyGenerator`, `KeyStore`, `Wallet.generator?`/`store?`; protocol `Request` ops `generate`/`import`; `parseRequest` accepts them (`algorithm` a non-empty string); `Harness` gains optional `importUi?(answer: 'ok' | 'cancel'): void` for wallets whose import needs a screen; `memoryWallet` gains both (`generator.algorithms = ['secp256k1']`; `store.import` takes the harness answer).
- [ ] **Step 1: Write the failing tests:** conformance — `generated key is listed` (when `generator`), `unknown algorithm is unavailable`, `imported key is listed` (when `store`), `cancelled import is denied`, all skipped when the property is absent; protocol — `generate`/`import` parse, `generate` without `algorithm` rejected.
- [ ] **Step 2:** `cd packages/signer && bun run test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `bun run test` → PASS.
- [ ] **Step 5: Commit** `feat(signer): wallets may offer a KeyGenerator and a KeyStore`.

### Task 3: wallet-local: generator and store over a vault

**Files:** Modify `packages/wallet-local/src/index.ts`; Test `packages/wallet-local/test/local.test.ts`.

**Interfaces:**
- Consumes: Task 2.
- Produces: `localWallet(vault: KeyVault, policy: LocalPolicy, store?: Storage, keys?: { generate?(): Promise<Address>; importKey?(k: Hex): Promise<Address>; importUi?(): Promise<Hex | null> }): Wallet` — `generator` present when `keys.generate`; `store` present when `keys.importKey` and `keys.importUi` (null → `denied`).
- [ ] **Step 1: Write the failing tests:** the conformance suite run with a `BrowserKeyVault` (memory persistence) passing generate/import; importing a held key returns it once (`keys()` has no duplicate); a wallet built without `keys` has neither property.
- [ ] **Step 2:** `cd packages/wallet-local && bun test test/local.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(wallet-local): generate and import through the vault`.

### Task 4: wallet-window and the simple wallet

**Files:** Modify `packages/wallet-window/src/client.ts`, `serve.ts`; `examples/simple-wallet/main.ts`, `index.html`; Test `packages/wallet-window/test/window.test.ts`, `examples/simple-wallet/main.test.ts`.

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces: `windowWallet(open, o?: { generator?: string[]; store?: boolean }): Wallet` (properties present per `o`); `serveWallet` answers `generate`/`import` from the served wallet's `generator`/`store`, else `unavailable`.
- [ ] **Step 1: Write the failing tests:** over `memoryLinks`: generate and import relayed and the key returned; a served wallet without them answers `unavailable`; `windowWallet` without options has neither property; a closed popup during import → `unavailable` (as other ops today). Simple wallet: its `localWallet` is built with generate/import, `importUi` resolving from its import form (cancel → null).
- [ ] **Step 2:** Run each → FAIL.
- [ ] **Step 3: Implement.** The simple wallet's import form, when opened by an `import` request, shows itself with Import / Cancel; its standalone generate and import buttons stay.
- [ ] **Step 4:** Run each → PASS.
- [ ] **Step 5: Commit** `feat(wallet-window): generate and import over mychain-wallet/1; the simple wallet serves both`.

### Task 5: App: the Wallets section

**Files:**
- Create: `packages/app/src/wallets/WalletsPage.tsx`, `packages/app/src/wallets/view.ts`
- Modify: `packages/app/src/shell/Nav.tsx` (`Section` gains `'wallets'`), `App.tsx`, `state.tsx` (`generate`/`importKey` leave `AppState`'s menu use; `onAdded`; `appWallets` built once with a `me` getter), `wallets/wallets.ts` (registrations per Global Constraints; This browser's `importUi` opens `ImportKeyDialog`), `shell/ProfileMenu.tsx`, `contacts/ContactDetail.tsx`, `walkthrough/rootMovesToAWallet.ts` (step 1 text: `Wallets → This browser → Import…`)
- Test: `packages/app/test/wallets.test.ts` (view functions), `packages/app/test/walkthrough.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4; plan 34's `keyGroups`.
- Produces: `keyRows(keys: KeyInfo[], groups: KeyGroupView[] | undefined): { address: Address; algorithm: string; name: string; groups: string }[]` (from the KeyGroup entries listing the key; `—` when none; empty strings when `groups` is undefined); `walletError(e)` mapping `denied` → `Cancelled.` and `unavailable` → `<label> can't do that.` (via plan 32's `text()` otherwise).
- [ ] **Step 1: Write the failing tests:** `keyRows` takes name and algorithm from the first group listing the key and lists every group's name; a key in no group → `—`; no chain → blanks; `walletError` copy; the walkthrough step 1 text names Wallets.
- [ ] **Step 2:** `cd packages/app && bun test test/wallets.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Wallets section: list of `wallets.list()`, detail with keys (`Connect` for wallets that need priming — those with a `prime` entry), Generate (algorithm select) and Import… shown per property, priming in the click; re-read keys after either. Profile menu drops Generate / Import. You contact shows the link. Plan 34's Wallets card on the chain page links to this section. `appWallets` built once; `browserWallet` reads `me` through a getter; `onAdded(a)` switches "You" and refreshes `held`.
- [ ] **Step 4:** Run `wallets.test.ts`, `walkthrough.test.ts`, `identity.test.tsx` one at a time; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): Wallets section — generate and import are wallet operations`.

### Task 6: Docs

**Files:** `docs/adr/decisions.md` (ADR-0033: composed `KeyGenerator`/`KeyStore` on a minimal `Wallet`; metadata on chain; the KeyVault rename), `docs/architecture.md` (entities: Wallet → optional KeyGenerator, KeyStore), `docs/board/board.md` (a card for this plan in Doing with the browser check unticked: generate and import in This browser and in the simple wallet from Wallets; Backlog: passkey-PRF UnlockProvider; keys in other algorithms that sign chain actions), `packages/app/README.md`, `examples/simple-wallet/README.md`, `packages/signer/README.md` if present. Confirm ids are free.

- [ ] **Step 1:** Write them in each file's existing format.
- [ ] **Step 2: Commit** `docs: plan 36 wallets nav, key generators and key stores (ADR-0033)`.
