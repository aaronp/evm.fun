# New chain: choose who governs it — design (short)

Date: 2026-12-01 · Status: draft for approval · Plan 48

## Intent

Aaron: creating a chain silently puts "You" (This browser's current key) in `admins` with a Key entry `This browser` /
`this-browser`. "We should have to choose a wallet, and the key then stores the walletId with the key entry." Later
(separate design): Contacts come from smart-contract data, and "you" is derived with an O(1) check of whether a public
key is held by a wallet on this device.

## Goals

- **New chain form** gains **Governed by**: a wallet (registered wallets; a popup wallet is connected in the click), then
  one of its keys, and a name for the key's entry (default the wallet's label for This browser keys: `This browser`;
  otherwise the wallet's label). Default selection: This browser, "You".
- **The bootstrap block** (still one block, all or nothing):
  - `admins` KeyGroup created with **the chosen key** as its only member;
  - `policy` (bootstrap: the sender), `keys` (Key Entries), rule `(chain, WRITE) → admins`;
  - ChainAccess admin set to `admins` (plan 44);
  - the chosen key's **Key entry** with the chosen wallet's id and the entered name (public key when the wallet
    reports it, else `0x`).
- **Who signs what:** the block's transactions are sent by "You" (This browser's current key: the sender pays nothing
  and gains no power — after the block the chain is governed by `admins`). The Key entry is written as a **signed
  action of the chosen key** (`act`, EIP-712, the plan 33 path) through its wallet, so a key in another wallet approves
  it there (popup); a This browser key signs without a popup. Cancelling the wallet's approval creates nothing.
- **No silent `This browser` entry** remains anywhere in chain creation.

## Non-goals

- Changing governance after creation (add/remove members works as today).
- Contacts from chain data and the O(1) "is this key on this device" check (next design).

## Approaches

- **A. Sender is "You"; the chosen key authorises its own entry by a signed action (chosen, Claude's call).** Works
  with every wallet (they sign typed data, not transactions).
- **B. The chosen key sends the whole block.** Needs wallets to sign raw transactions, which the wallet interface
  doesn't offer.
