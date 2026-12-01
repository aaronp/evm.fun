# Where a key is used; change its protection; rename a wallet — design (short)

Date: 2026-12-01 · Status: approved (Aaron: "Add the reverse index now too, go ahead") · Plan 50

## Intent

Aaron, on a This browser key's drawer: "add an option to update the protection", "be able to edit the 'this browser'
name", and "O(1) query the chains … to see where the key is used … if it's in multiple places, we can show all of them".

## Goals

- **Which groups hold a key, in one read (contract change).** The chain's **Aliases** (its inventory) also keeps a
  membership index: `groupsOf(address key) → address[]`, maintained by the groups themselves: `joined(key)` /
  `left(key)` record `msg.sender` as the group. `KeyGroup` takes the index's address in its constructor (zero = none)
  and reports its first key, every `add` and every `remove`. Readers keep only addresses that are listed key groups
  (a contract that isn't a listed group can write to the index but is never shown).
- **Where a key is used, across this device's chains:** per chain, its Key entry (`KeyEntries.has`/`entry`: one read)
  and its groups (`groupsOf`: one read, filtered to listed key groups). The workspace answers for every chain; the
  number of reads grows with chains, not with keys or members.
- **Wallet key drawer — "Used on"**: one row per chain: the chain's name, the entry's name (linked to that Key entry,
  `sel`) or `not registered` (linked the same way, offering Register), and its groups (each linked to that group). Empty:
  `Not used on any chain yet.`
- **Change protection** (This browser keys): the drawer's Protection gets `Change ▾` with Passkey, Passphrase, No
  protection. The key is unlocked its current way, encrypted again with the new one, and saved; same address, nothing on
  chain changes. As with Generate, a passphrase must match the passphrase keys already held.
- **Rename a wallet** (This browser and any other): a pencil by the wallet's name on its page; the name is kept on this
  device only. Chains record the wallet's id, so existing entries keep pointing at it; names already written on chain
  stay as they were.
- **Docs**: ADR-0045; architecture entities; READMEs (contracts, keys, workspace, app). A fresh local deploy is needed.

## Non-goals

- Contacts from contract data; "you" by an O(1) on-device check (t-209, later).
- Changing names already written in Key entries when a wallet is renamed.

## Approaches

- **A. The index in Aliases (chosen, Claude's call).** Aliases is deployed before `admins` in the bootstrap block, so the
  first group can report into it; no new contract, alias or app kind.
- **B. A separate KeyIndex contract.** Cleaner single purpose, but a new alias and kind, and the bootstrap order changes.
- **C. Ask each group `isMember`.** No contract change, but one read per group.

## Claude's calls

- The index accepts reports from any contract (a group reports from its own constructor, before it is listed); readers
  filter to listed key groups. Ceiling: a hostile contract can make a key's list longer (ponytail note in the contract).
- Rename applies to every wallet, not only This browser (same code).
