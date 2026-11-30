# Choosing how This browser protects a key — design (short)

Date: 2026-11-30 · Status: approved (Aaron) · Plan 37, after plan 36 · Entities:
[`docs/architecture.md`](../../architecture.md#entities-the-source-of-truth)

## Intent

Aaron: opening the app prompts for a passphrase (the silent first-run key is passphrase-encrypted). This browser
should let you choose, when it makes a key, how it is protected: **passkey (PRF)**, **passphrase** or **nothing**.

## Goals

- This browser's Generate and Import screens ask **Protect with: Passkey · Passphrase · Nothing**.
- Each key is unlocked by the mechanism it was stored with (`StoredKey.ref`, already per key).
- The first-run key is protected with **nothing**: opening the app never prompts.
- This browser's key list shows each key's protection.

## Non-goals

- Changing an existing key's protection (backlog card).
- Protection choices for popup wallets (their own pages decide).

## Anti-goals

- Widening the `Wallet` / `KeyGenerator` / `KeyStore` interfaces for one wallet's option (plan 36: minimal).

## Approaches

- **A. The choice on This browser's own screens (chosen).** The wallet asks on its own dialog, like Import's secret.
- **B. An option on `KeyGenerator.generate`.** Leaks a wallet-specific choice into the shared interface.
- **C. One protection per browser.** Doesn't give per-key choice; still prompts on first run unless it's "nothing".

## Design

- **`@evmb/keys`:** `UnlockRef`'s unused `{ mechanism: 'unused' }` becomes `{ mechanism: 'none' }`. New providers:
  - `noneProvider({ persistence })`: its secret is a random 32 bytes kept in meta `none-secret`; never prompts.
  - `passkeyProvider({ persistence, credentials?, rp? })`: one passkey per browser, created on first use (WebAuthn,
    `prf` extension; id in meta `passkey-id`); unlock evaluates PRF with a salt from meta `passkey-prf-salt` and
    uses the 32-byte result as the secret. A cancelled passkey sheet → `Error('cancelled')`; an authenticator
    without PRF → a readable error.
  - `BrowserKeyVault` takes extra `providers`; `generate(mechanism?)`, `importKey(k, mechanism?)` pick one (default:
    its `provider`, so every existing caller is unchanged); unlocking uses the key's stored mechanism. The "new secret
    must open a held key" check compares only keys with the same mechanism.
- **`@mychain/wallet-local`:** `LocalKeys` becomes `{ generate?(): Promise<Address | null>; import?(): Promise<Address | null> }`
  — each runs the host's own screen; `null` → `WalletError('denied')`. (Claude's call: lets the screen carry the
  protection choice without a side channel; the simple wallet adapts.)
- **App:** a New key dialog (protection radio) for Generate; Import's dialog gains the same radio; the first-run key
  uses `none` silently. The passphrase prompt's "first run" means "no passphrase-protected key held yet". This
  browser's `keys()` labels each key (`Passkey`, `Passphrase`, `No protection`) and the Wallets page shows the label.
  Lock forgets unlocked signers of every kind (a `none` key reopens without a prompt).
- **Defaults (Claude's calls):** the radio defaults to Passphrase; Passkey is shown disabled when
  `PublicKeyCredential` is missing.

## Verifying

- keys: each mechanism round-trips (generate → sign) with a fake `CredentialsContainer`; a key opens with its own
  mechanism; the held-key check is per mechanism; passkey cancel → `cancelled`.
- wallet-local: `null` from either screen → `denied`.
- app: first-run passphrase detection; key labels.
- **Browser check:** a fresh browser opens without a prompt; generate one key of each kind; sign with each; Lock,
  then sign again (passkey sheet, passphrase prompt, nothing).
