# Plan 37: Choosing how This browser protects a key — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** This browser's Generate and Import ask "Protect with: Passkey · Passphrase · Nothing"; each key unlocks by
its own mechanism; the first-run key uses nothing, so opening the app never prompts.

**Architecture:** `@evmb/keys` gains `noneProvider` and `passkeyProvider`; `BrowserKeyVault` holds several providers
and picks by the key's stored `ref.mechanism`. `@mychain/wallet-local`'s `LocalKeys` becomes two host-screen
functions so the screen carries the choice. The app adds the radio to its dialogs and labels keys.

**Tech Stack:** Bun, TypeScript, viem 2.58, WebAuthn PRF, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-11-30-key-protection-design.md`](../specs/2026-11-30-key-protection-design.md)

## Global Constraints

- Mechanisms are `UnlockRef['mechanism']`: `'passkey-prf' | 'passphrase' | 'none'` (`'unused'` renamed `'none'`; it has no users).
- Meta keys: `none-secret` (32 random bytes), `passkey-id` (credential id bytes), `passkey-prf-salt` (32 random bytes). Existing `passphrase-salt`, `passphrase-id`, `wallet-salt` unchanged.
- `BrowserKeyVault({ persistence, provider, providers?, idleLockMs? })`: `provider` stays the default for `generate()` / `importKey(k)` with no mechanism, so every existing caller is unchanged.
- A cancelled passkey sheet (`NotAllowedError`) → `Error('cancelled')`. No PRF result → `Error("This browser's passkey can't protect keys (no PRF support).")`.
- `LocalKeys = { generate?(): Promise<Address | null>; import?(): Promise<Address | null> }`; `null` → `WalletError('denied')`. Unknown algorithm still → `unavailable`.
- Labels: `Passkey`, `Passphrase`, `No protection`. Radio copy: `Protect with` — `Passkey` · `Passphrase` · `Nothing`; default `Passphrase`; Passkey disabled when `typeof PublicKeyCredential === 'undefined'`.
- The `Wallet`, `KeyGenerator`, `KeyStore` interfaces don't change.
- Local only; no servers on 5173/5174/8080 in tests. Tests one file at a time (`cd packages/<p> && bun test <file>`). Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, `.run/`, root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`, `welive.here/`.

## Review Focus

1. A browser holding only a `none` key, then generating a Passphrase key → the prompt is "Choose a passphrase" (with confirm), and any passphrase is accepted (Tasks 1, 3).
2. With a passphrase key held, generating a second passphrase key with a wrong passphrase → `Wrong passphrase`, nothing stored; the same check never runs against `none`/passkey keys (Task 1).
3. Lock, then sign with a `none` key → no prompt; with a passkey key → the passkey sheet (Task 1).
4. Cancelling the New key or Import dialog → `Cancelled.`, no key added (Tasks 2, 3).
5. A key stored with a mechanism the vault has no provider for → a readable error naming the mechanism, not a crash (Task 1).

---

### Task 1: keys: none and passkey providers; a vault of several

**Files:** Modify `packages/keys/src/types.ts`, `browserKeyVault.ts`, `index.ts`; Create `packages/keys/src/none.ts`, `packages/keys/src/passkey.ts`; Test `packages/keys/test/keys.test.ts`, Create `packages/keys/test/passkey.test.ts`.

**Interfaces — Produces:**
```ts
noneProvider(o: { persistence: KeyPersistence }): UnlockProvider            // ref { mechanism: 'none' }
passkeyProvider(o: { persistence: KeyPersistence; credentials?: CredentialsContainer; rp?: { id?: string; name: string } }): UnlockProvider
  // ref { mechanism: 'passkey-prf', credentialId } (base64url of meta passkey-id once created)
BrowserKeyVault: generate(m?: Mechanism): Promise<Address>; importKey(k: Hex, m?: Mechanism): Promise<Address>
  mechanismOf(a: Address): Promise<Mechanism | undefined>
firstPassphrase(stored: StoredKey[]): boolean   // no key with ref.mechanism === 'passphrase'; in passphrase.ts
type Mechanism = UnlockRef['mechanism']
```
- [ ] **Step 1: Write the failing tests** (`keys.test.ts`, memory persistence):
  - `none: generate and sign without asking` — vault with passphrase `provider` whose `ask` throws, `providers: [noneProvider]`; `generate('none')` then `resolve(a).withSigner(s => s.signMessage(...))` succeeds; `mechanismOf(a) === 'none'`.
  - `each key opens with its own mechanism` — a `none` key and a passphrase key; after `lock()`, signing the `none` key calls `ask` 0 times, the passphrase key once.
  - `held-key check is per mechanism` — a `none` key held; the first `generate('passphrase')` accepts any passphrase; a second with a different passphrase → `WrongPassphrase`, nothing stored.
  - `firstPassphrase` — true for `[]` and `[none key]`, false once a passphrase key is held.
  - `unknown mechanism` — a stored key with `ref.mechanism: 'passkey-prf'` and no such provider → rejects with a message containing `passkey-prf`.
  - `importKey(k, 'none')` of a held key returns it with no prompt (unchanged idempotence).
- [ ] **Step 2: Write the failing tests** (`passkey.test.ts`, a fake `CredentialsContainer` whose `create` returns `{ rawId }` and whose `get` returns `getClientExtensionResults() → { prf: { results: { first: HMAC(rawId, salt) } } }`): generate → sign → lock → sign round-trips; `create` called once across two keys; `get` called with `allowCredentials` = that id and `extensions.prf.eval.first` = meta `passkey-prf-salt`; `get` rejecting `DOMException('…','NotAllowedError')` → `Error('cancelled')`; no `prf.results` → the Global Constraints no-PRF message.
- [ ] **Step 3:** `cd packages/keys && bun test test/keys.test.ts` and `bun test test/passkey.test.ts` → FAIL.
- [ ] **Step 4: Implement.** Vault keeps providers by `mechanism` (`provider` plus `providers`); `withKey(purpose, mechanism, fn)` uses that provider; `add` checks only held keys with the same mechanism; `signer` uses the stored `e.ref.mechanism`. `passkeyProvider` creates on first `withUnlocked` (user id random, `pubKeyCredParams` ES256 and RS256, `authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' }`, `extensions: { prf: {} }`), stores the id via `ensureMeta('passkey-id', …)`, then always unlocks with `get` (`// ponytail: two sheets on first use; read PRF from create() when browsers agree`).
- [ ] **Step 5:** Run both → PASS; then `cd packages/wallet-local && bun test test/local.test.ts` and `cd packages/workspace && bun test test/identity.test.ts` → PASS (unchanged callers).
- [ ] **Step 6: Commit** `feat(keys): protect each key with a passkey, a passphrase or nothing`.

### Task 2: wallet-local: host screens return the key

**Files:** Modify `packages/wallet-local/src/index.ts`, `examples/simple-wallet/keys.ts`, `examples/simple-wallet/main.ts`; Test `packages/wallet-local/test/local.test.ts`, `examples/simple-wallet/main.test.ts`.

**Interfaces — Produces:** `LocalKeys` per Global Constraints; `localWallet` offers `generator` when `generate` is given, `store` when `import` is given; `keys()` returns `{ address, label }` when the host passes `label?(a: Address): Promise<string | undefined>` in `LocalKeys`.
- [ ] **Step 1: Write the failing tests:** conformance still passes with the new shape; `generate` resolving `null` → `denied`; `import` resolving `null` → `denied`; `keys()` carries `label` from `label(a)`; no `keys` arg → neither property. Simple wallet: `simpleKeys` still serves import from its form (cancel → `null`).
- [ ] **Step 2:** Run each → FAIL.
- [ ] **Step 3: Implement.** `simpleKeys(vault, form)` returns `{ generate: () => vault.generate(), import: async () => { const k = await ask(form)(); return k && vault.importKey(k) } }`.
- [ ] **Step 4:** Run each → PASS.
- [ ] **Step 5: Commit** `refactor(wallet-local): the host's generate and import screens return the key`.

### Task 3: App: the protection choice, first run without a prompt, labels

**Files:** Create `packages/app/src/keys/NewKeyDialog.tsx`, `packages/app/src/keys/protection.ts`; Modify `packages/app/src/keys/ImportKeyDialog.tsx`, `keys/UnlockDialog.tsx` (copy), `state.tsx`, `App.tsx`, `wallets/wallets.ts`, `wallets/WalletsPage.tsx`; Test `packages/app/test/wallets.test.ts`.

**Interfaces:**
- Consumes: Task 1 (`noneProvider`, `passkeyProvider`, `generate(m)`, `importKey(k, m)`, `mechanismOf`, `firstPassphrase`), Task 2 (`LocalKeys`).
- Produces: `protection.ts`: `PROTECTIONS: { id: Mechanism; label: string }[]` (`passkey-prf` → `Passkey`, `passphrase` → `Passphrase`, `none` → `Nothing`); `protectionLabel(m?: Mechanism): string | undefined` (`Passkey` / `Passphrase` / `No protection`). `NewKeyDialog({ onCreate(m: Mechanism): Promise<void>; onClose() })`; `ImportKeyDialog`'s `onImport(key: Hex, m: Mechanism)`. `AppState.generateAsk?` / `importAsk?` answer `Mechanism | null` / `{ key: Hex; m: Mechanism } | null`.
- [ ] **Step 1: Write the failing tests:** `protectionLabel` for each mechanism and `undefined`; the Wallets view shows a key's label (extend `keyRows` with `label` from `KeyInfo.label`, shown after the address in muted text).
- [ ] **Step 2:** `cd packages/app && bun test test/wallets.test.ts` → FAIL.
- [ ] **Step 3: Implement.** In `state.tsx`: vault `providers: [noneProvider, passkeyProvider({ persistence, rp: { name: 'Chain workspace' } })]`; first run `core.store.generate('none')` (no prompt); the passphrase `ask`'s `firstRun` is `firstPassphrase(await persistence.list())`; `local.generate` opens `NewKeyDialog` and resolves `null` on close, else `unlocked(() => store.generate(m))`; `local.import` opens `ImportKeyDialog` likewise; `local.label = (a) => store.mechanismOf(a).then(protectionLabel)`. `UnlockDialog`'s `FIRST_RUN`: `It encrypts the keys you protect with a passphrase; it can't be recovered.` Import intro drops "encrypted with your passphrase". Passkey radio disabled per Global Constraints.
- [ ] **Step 4:** Run `wallets.test.ts`, `walkthrough.test.ts`, `identity.test.tsx` one at a time; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): choose how This browser protects a key; no prompt on first run`.

### Task 4: Docs

**Files:** `docs/adr/decisions.md` (ADR-0034: per-key protection on This browser; choice on the wallet's own screen; first-run key unprotected), `docs/board/board.md` (t-191 in Doing for this plan, browser check unticked per the spec's Verifying; t-189 folded into it and closed; Backlog t-192 "Change an existing key's protection"), `docs/risks` if an entry covers keys at rest (note `none` keys are readable by anything with this origin's storage), `packages/keys/README.md` and `packages/app/README.md` if present. Confirm ids are free.
- [ ] **Step 1:** Write them in each file's existing format.
- [ ] **Step 2: Commit** `docs: plan 37 key protection (ADR-0034)`.
