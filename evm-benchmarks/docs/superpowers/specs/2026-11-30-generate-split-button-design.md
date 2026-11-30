# Generate as a split button — design (short)

Date: 2026-11-30 · Status: approved (Aaron) · Plan 38b, follows plan 37's protection choice

## Intent

Aaron: the Wallets page header shows a one-item `secp256k1` dropdown, and Generate opens a New key modal just to pick a
protection. Show the algorithm as a fixed label, and make Generate a split button whose menu picks the protection,
with an icon for the chosen one.

## Goals

- A wallet offering **one** algorithm shows it as plain text; several keep the dropdown (no wallet-id branching).
- This browser's **Generate** is a split button: `[icon Generate | ▾]`. The main part generates with the shown
  protection, no modal. ▾ opens a menu (the profile menu's style): Passkey, Passphrase, Nothing, the current one ticked;
  choosing one sets it and generates. Default Passphrase; the last choice is remembered (localStorage, try/catch).
  Passkey disabled when `PublicKeyCredential` is missing.
- Icons (inline SVG, like the app's others): Passkey a fingerprint, Passphrase a closed lock, Nothing an open lock.
  Used in the split button, its menu, Import's radio, and before each key's protection label in the key list.
- The passphrase prompt and passkey sheet still appear when the chosen protection needs them; a cancel shows
  `Cancelled.` and adds nothing.
- Import keeps its dialog (it needs the secret).

## Non-goals / anti-goals

- No change to the shared `Wallet` / `KeyGenerator` interfaces (plan 37). Other wallets keep a plain Generate.
- No New key modal left behind (`NewKeyDialog` goes; `ProtectionPicker` stays for Import).

## Design (Claude's calls)

- The app passes the split button's choice only to the wallet it built from `LocalKeys` (This browser). This
  browser's `local.generate` host screen uses the app's current protection directly instead of opening a dialog.

## Approaches

- **A. App-held choice read by This browser's host screen (chosen).** No interface change; the screen already lives
  in the app.
- **B. A `protection` option on `KeyGenerator.generate`.** Widens the shared interface for one wallet (plan 37's
  anti-goal).
