# Remove the Copy and paste wallet — design (short)

Date: 2026-11-30 · Status: approved (Aaron) · Plan 38d

## Intent

Aaron: get rid of the "Copy and paste" wallet. The Simple wallet popup covers signing with a key this browser
doesn't hold.

## Goals

- Remove the `manual` wallet ("Copy and paste") from the app: `manualWallet`, `ManualUi`, `WalletPrompt` (its
  "Sign with which key?" chooser and paste dialog), `SignDialog` (payload JSON, `cast` and bun scripts, paste and check),
  `walletAsk` state, and the walkthrough step `add-pasted-key`.
- Keep "or paste an address" in Add key, New key group and Register key (a field, not a wallet). A pasted key records
  no wallet id (`''`, shown `—`).
- Keys already recorded with wallet id `manual` show `manual` and sign through the default wallet, like any unknown id.
  Nothing on chain changes.
- Docs: ADR-0037 (supersedes ADR-0029's copy-and-paste signing), `docs/architecture.md` wallets, `packages/app/README.md`,
  a board card for the browser check (t-199, Doing).

## Non-goals

- Removing the workspace's signed-action helpers (`pendingAction`, `checkSignature`); list any left unused.

## Approaches

- **A. Remove the wallet and its dialogs; keep the paste field (chosen).**
- **B. Hide it from the Wallets list only.** Leaves dead code and a second signing path to maintain.
