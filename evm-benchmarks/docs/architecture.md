# mychain.dev in the big picture: wallets, chains, apps

Date: 2026-11-28 · Status: draft · Related: [`identity.md`](identity.md), ADRs in [`adr/decisions.md`](adr/decisions.md)

## The three layers

```
 (c) apps            eyam.fun, welive.here (as an app), mychain.dev's own app
        │  imports the mychain.dev client library; holds session keys
        ▼
 (b) mychain.dev     chains + contracts. Knows public keys and metadata, checks signatures. Never holds a user's key.
        ▲
        │  Signer seam: wallet.grant(scope) -> grant.signer signs typed data within the scope
 (a) wallets         welive.here (better-auth, a key per device), the test wallet, any other
```

- **(a) Wallets** make and keep private keys, authenticate the user however they like (better-auth, passkey,
  password), and sign bytes on request. mychain.dev doesn't know how.
- **(b) mychain.dev** is chains whose contracts are the stored procedures: identity (`KeyGroup`, `Profile`,
  `Session`), access (`ChainAccess`, policies), data (KeyValueStore and others). Its rule: **authority is a signature
  by a key some contract lists.** How the signature got here is not its concern.
- **(c) Apps** use one or more chains (personal, site, team, messaging) through the client library. An app may also
  be a wallet's front end: **welive.here is both** a wallet and an app (the user's account and personal chain).

## The seams

1. **Signer: wallet, grant, signer** (wallet ↔ mychain.dev). The app asks a `Wallet` for a `Grant` scoped to a chain,
   contract and functions; the wallet picks the key; the grant's `Signer` signs EIP-712 typed data only inside that
   scope (`@mychain/signer`). Wallets behind it: this browser's keys (`wallet-local`), a wallet at another URL over
   `postMessage` (`wallet-window`, `mychain-wallet/1`; welive.here next), and copy/paste. Wallets never sign
   transactions or worker requests; the app's own key does. **Wallets are found by opaque id** (plan 33, ADR-0031):
   the app registers them (`createWallets().register(id, wallet, label)`) and looks one up with `get(id)`; each key
   records its wallet id in KeyGroup's `signingUrl`, and the app never branches on how a wallet signs.
2. **Signed actions** (mychain.dev ↔ contracts). A wallet signs one typed message (EIP-712) naming a contract call;
   the contract checks the signer is allowed; anyone may submit it. This is what lets a wallet's key act without the
   app holding it, and it is the unit that thresholds (`kt`) and the action inbox collect signatures on.
3. **Session request** (app ↔ mychain.dev). An app makes its own key and asks for a session (`evmb:session-request`,
   origin from the browser). Once approved, the app signs everyday writes with its session key, no wallet involved.
4. **Policy reference** (host ↔ chains). A contract on a chain, `(chain, address)`, implementing
   `IAllows.allows(caller, action, owner)`. The hosting service is configured with references, not rules: "deploy a
   chain if `(root, deployPolicy)` allows the signer `deploy`". Cross-chain rules (e.g. "members of eyam.fun's
   `Members` may deploy a personal chain") are evaluated by the host, which can read every chain; a contract can only
   check its own chain.

## Entities (the source of truth)

Drawn from what is built (plan 46), not from the plans. Every contract below can be installed on any chain; the
contracts, not where the chain runs, decide who may act. A chain's governance starts at **ChainAccess**: its `admin` is
the `admins` KeyGroup (set in the bootstrap), and ChainAccess's admin may change itself, Aliases, readers, writers,
deployers and invites. A contract's rule points at a **key set**; a key set resolves to keys; each key records which
wallet holds it. The app reaches a wallet only by its id.

```mermaid
erDiagram
  APP ||--o{ WALLET : "registers by id"
  WALLET ||--o{ KEY : "holds (walletId)"
  WALLET |o--o| KEY_GENERATOR : "may offer (plan 36)"
  WALLET |o--o| KEY_STORE : "may offer (plan 36)"
  CHAIN ||--|| CHAIN_ACCESS : "has one"
  CHAIN ||--|| ALIASES : "has one (inventory)"
  ALIASES ||--o{ CONTRACT : "lists by name and recipe"
  CHAIN_ACCESS }o--|| KEY_GROUP : "admin = admins"
  CHAIN_ACCESS |o--o| SESSION : "sessions (identity)"
  ALIASES }o--|| CHAIN_ACCESS : "onlyAdmin asks isAdmin"
  KEY_GROUP }o--o| ALIASES : "reports members (joined/left)"
  KEY_GROUP ||--|{ KEY : "holds (addresses only)"
  KEY_GROUP |o--|| KEY_SET : "is a"
  ALLOW_LIST |o--|| KEY_SET : "is a"
  KEY_SET ||--o{ KEY : "resolves to"
  POLICY ||--o{ RULE : "holds"
  RULE }o--|| KEY_SET : "allows"
  KEY_ENTRIES }o--|| POLICY : "guarded by"
  KEY_ENTRIES ||--o{ KEY : "records metadata"
  PROFILE }o--|| KEY_GROUP : "me, onlyMe"
  SESSION }o--|| PROFILE : "profile.me, onlyMe"
  ONBOARDING }o--|| KEY_SET : "issuers (IAllows)"
  HTTP_API }o--|| CONTRACT : "serves target's views"
  TOKEN }o--|| KEY : "owner"
  IDENTITY ||--o{ KEY_SET : "answers allows (not built, plan 39)"

  WALLET { string id "opaque, app-local" string label "renamable on this device" }
  KEY_GENERATOR { string algorithms "generate({ algorithm })" }
  KEY_STORE { string import "the wallet takes the secret on its own screen" }
  KEY { address key string algorithm string name string walletId "Key Entries; empty = default" uint addedAt }
  CHAIN_ACCESS { address admin "the deployer at construction; the bootstrap sets it to admins; onlyAdmin" }
  ALIASES { address access "constructor(access_); register/remove onlyAdmin via ChainAccess.isAdmin; groupsOf(key) membership index" }
  KEY_GROUP { address address "kind key-group; self-governing: onlyMember add/remove; admins and me are instances; reports to its index" }
  KEY_ENTRIES { address address "alias keys; one per chain; Guarded by POLICY" }
  POLICY { address address "alias policy; (contract, action) to key set; bootstrap key sets the first rule; rulesFor(key set) reverse index" }
  PROFILE { address address "alias profile; onlyMe: me's members edit metadata and named groups" }
  SESSION { address address "alias sessions; onlyMe: me's members approve and revoke site keys" }
  ONBOARDING { address address "issuers (IAllows) issue and revoke codes; anyone redeems a code" }
  HTTP_API { address address "its admin sets editors and callers" }
  TOKEN { address address "MintableToken; owner mints" }
  ALLOW_LIST { address address "IAllows; members add and remove (onlyMember)" }
  IDENTITY { string note "not built (plan 39): a KeyGroup or other Identities" }
  KEY_SET { address address "IAllows: is this signer one of these keys?" }
  RULE { address contract bytes4 action "selector, or READ/WRITE" }
  CONTRACT { string name "Aliases entry" string kind "found by its recipe" }
```

**Where a chain runs.** The contracts decide; where a chain runs only changes the transport. A local chain is a dump in
the browser (calls are sent into it); a deployed or shared chain is reached through the worker. Both give the same
answer to "may this key act?", because both read the chain's own ChainAccess, Aliases, Policy and key groups, and
every kind can be offered on every chain and is refused only by the contracts. The worker has one special case: it
creates a chain when a code is redeemed against **root's** Onboarding (the code hashes, remaining uses and ttl pass
on chain), and only then. Deploy sends the chain as it is: its dump and its Aliases address. The worker serves the
chain through that Aliases and the ChainAccess it points to, so `admins`, grants, sessions and identity carry over
(ADR-0042). Root is the bootstrap case: the root admin creates it without a code.

What a chain holds after `createChain` (workspace bootstrap): ChainAccess and Aliases (in the same block Aliases lists itself as `aliases`, recipe `builtin:aliases`; plan 51, ADR-0047), then `admins` (KeyGroup with the chosen
key: the New chain form's Governed by, default the current key), `policy` (Policy), `keys` (KeyEntries), the rule chain WRITE to `admins`, the chosen key's entry (the chosen key signs it through its wallet; the block is always sent by the current key, which
is no admin unless chosen), and `ChainAccess.setAdmin(admins)`. "Set up identity" (`setupIdentity`) adds `me` (KeyGroup), `profile` and `sessions`, then
`ChainAccess.setSessions`. Everything else (Token, Onboarding, HttpApi, more KeyGroups, market kinds) is installed from
`apps/kinds.ts`.

- **Wallet**: registered in the app with `createWallets().register(id, impl, label)`; how it signs (this browser,
  a popup wallet, later a library or a phone) is invisible to the app. A wallet may also offer a
  **KeyGenerator** (make a key in an algorithm it lists) and a **KeyStore** (import a key); the app shows Generate and
  Import only when they exist. A wallet's label can be renamed on this device (localStorage); chains record its id, so nothing on chain changes. Principle: wallets hold keys and sign; a key's metadata (name, algorithm, wallet id,
  groups) lives on chain (Key Entries), never in the wallet.
- **Current key** (plan 53, ADR-0049): one `SigningSession` (`@mychain/signer`: `{ key, wallet, grant, account }`) chosen
  from any key in any wallet (profile menu → Current key; Sign in chooses it again). Every send, signed read and signature
  the workspace makes goes through it; with none, reads and actions stop with `SignInNeeded`. Its grant is chain-wide
  (`chain: '*'`, `contract: '*'`, `deploy`); choosing This browser's key is the consent, a popup wallet confirms on its own
  screen. Authority stays in the contracts: the current key may do only what the chain's ChainAccess and Policy allow.
- **Key**: an address; its metadata (name, algorithm, wallet id, added) is one entry in **Key Entries**. A key with no entry is unregistered.
- **Key Entries** (plan 38): one per chain, guarded by the Policy; register, update, remove.
- **KeyGroup**: member addresses only, no metadata. Each governs itself (`onlyMember` adds and removes); `admins` governs the chain through ChainAccess. It reports its first key, each add and each remove to its index, the chain's Aliases (plan 50, ADR-0045).
- **Where a key is used** (plan 50, ADR-0045): Aliases keeps `groupsOf(key)`, written by the groups themselves (any contract can write; readers keep listed key groups only). With Key Entries' `has`/`entry`, the workspace's `keyUse(key)` answers per chain in two reads, whatever the number of groups or members; a This browser key's drawer shows it as **Used on**.
- **Display metadata** (plan 42, ADR-0046): each Aliases entry has a JSON meta `{ label?, icon?, position? }` (`meta`/`setMeta`, chain admin only; `metas()` in `all()` order, kept by name). The workspace gives every `ContractView` its `meta` (`{}` on an older Aliases); the app shows the label wherever it names a contract (the alias stays the key for links and lookups), the icon (one of the app's type icons) on the card and title, and orders the grid and a collection's rows by position, then Aliases order.
- **The Aliases app** (plan 51, ADR-0047): every chain's bootstrap (`setupTxs`/`setupLayout`, the same for a local chain, a cloud chain and root) registers Aliases in itself, so it is an ordinary installed contract (a kept name, no Uninstall). Its app is a table of every installed contract in display order with an edit drawer (label, icon, Move up / Move down within the table, Open, Uninstall), built on plan 42's `setMeta`, `move`, `labelOf` and `iconOf`. Chains made before it keep working without the card.
- **Policy** (plan 38): rules `(contract, action) -> key set`; `admins` is its default. Only Key Entries and the Policy itself are guarded until plan 39.
- **`admins` vs `me`**: `admins` is the chain's governing KeyGroup. `me` stops being an Aliases name and becomes the Profile's identity (plan 40); plan 38 leaves the `me`-alias code alone.
- **Identity** (plan 39) is `not built (plan 39)`; **Profile** and **Sessions** are built: `onlyMe`, where `me` is a KeyGroup, installable on any chain.
- **Key set**: anything answering `IAllows.allows(caller)`: KeyGroup, AllowList; later Session keys, any-of groups.
- **Rule** (plan 35, Policy built in plan 38): a contract's action points at a key set. Policy also indexes rules by key set (`rulesFor`, plan 49, ADR-0044), so "what does this group control?" is one read and "who governs this contract?" is `ruleOf`.
- **Links** (plan 49, ADR-0044): a key group's app lists what it controls (each contract linked to its app); a member's `Edit entry` opens Key entries on that key (`sel`), which offers Register for a key with no entry; a guarded contract's app says `Governed by <group>`, linked to the group. All are URL navigation (`app`, `sel`), no extra state.
- **Contracts as apps** (plan 41, ADR-0038): the app's one list of contract **kinds** (`app/src/apps/kinds.ts`, ids = recipe ids) says what a chain can install and how an installed contract looks and opens. **Aliases is the inventory**: an installed app is an Aliases entry, its kind found by the entry's recipe (never by its name); an unknown recipe is Custom and opens on Read & write. Uninstall removes only the entry (the contract stays); the chain's own names (`aliases`, `me`, `admins`, `policy`, `keys`, `profile`, `sessions`) can't be removed.
- Known overlaps (access-control audit card): ChainAccess's own `IKeyGroup` beside `IAllows`; AllowList and KeyGroup
  are both self-governing key lists; the app's off-chain contact "groups" are not key groups.

## Domains in this repo

| Domain | Packages today | Direction |
|---|---|---|
| Execution, blocks, persistence, messaging | `core`, `node` (node, follower, store, sql, live) | Split from the Cloudflare host |
| Compilation | `solc` | — |
| Our contracts | `contracts` | Grows signed actions, policies |
| Marketplace | `app/studio/catalogue` | Its own domain later |
| Cloud deployment (a consumer) | `node` (worker, router, service) | Keeps only policy references: no `ROOT_ADMIN`, invite codes or root rules |
| Client library | `workspace` | What apps import; depends on a Signer, not a key store |
| Wallet | `keys` (the test wallet) | Behind the Signer seam |
| mychain.dev app | `app`, `web` | — |

## The case study end to end

1. A moderator sets up the **eyam.fun chain**: `Members`, `RequestedUsers`, a moderators group, eyam.fun's data
   contracts.
2. A user signs in on eyam.fun and is sent to **welive.here** (with eyam.fun's clientId). welive.here signs them in
   (better-auth) and has a key for this device.
3. Knowing the caller is eyam.fun, welive.here applies sensible defaults:
   - deploys the user's **personal chain** (`me` = their device keys, Profile, Sessions), sponsored by eyam.fun: the
     host's deploy policy allows it because of eyam.fun's rule;
   - adds the user to eyam.fun's `RequestedUsers`, named by `(personal chain, me)`, with the welive.here userId as a
     label only;
   - approves eyam.fun's session key on the chains it needs.
4. eyam.fun writes with its session key, as the ACLs allow.
5. A moderator (in eyam.fun's UI or welive.here's) moves the user from `RequestedUsers` to `Members`.
6. On welive.here, admins, moderators and users edit their details and permissions away from the defaults.

## Roadmap (each a design, plan and build of its own)

1. **Signed actions and the Signer seam.** A key mychain.dev doesn't hold (welive.here's, via copy/paste) rotates
   root. Spec: [`superpowers/specs/2026-11-28-signed-actions-design.md`](superpowers/specs/2026-11-28-signed-actions-design.md).
   Now also the Signer seam as **wallet / grant / signer** (plan 32, ADR-0030): the app asks a wallet for a grant
   scoped to a chain, contract and functions, and the grant signs typed data only inside it. Spec:
   [`superpowers/specs/2026-11-29-wallet-grant-signer-design.md`](superpowers/specs/2026-11-29-wallet-grant-signer-design.md).
   **Next: the chain policy** (Aaron's model): one `allows(signer, target, action)` contract question replaces
   ChainAccess roles, Session grants and the worker's gate; `eligible()` is where it plugs in.
2. **Policy references for the host.** The worker asks `(root, deployPolicy)` instead of Onboarding codes and
   `ROOT_ADMIN`; sponsorship as a cross-chain rule.
3. **welive.here transport.** The transport is built (`@mychain/wallet-window`, `mychain-wallet/1`); welive.here as a wallet (library first, popup wallet optional; kind to decide) is t-165.
4. **Thresholds and the inbox.** `kt` on KeyGroups; a contract that collects signatures on one action.
5. **The eyam.fun case study.** `Members`/`RequestedUsers`, sign-in via welive.here, the personal chain, sessions.
6. **Package split.** The Cloudflare host out of `node`; the client library free of the host.

Open: whether a user's on-chain name is `(personal chain, me)` (proposed above) or the userId.
