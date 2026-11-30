# Contracts as apps — design

Date: 2026-11-30 · Status: draft for approval (builder check done) · **Plans 41–43** (Claude's call: these run before plan 39, Identity and
policy rules, and plan 40, Contacts from the chain, since Aaron raised them now) · Entities:
[`docs/architecture.md`](../../architecture.md#entities-the-source-of-truth)

## Intent

Aaron: contract management, installation and screens are custom rather than general. Key entries is a one-off table
on top of "All contracts". Install offers only three built-ins while `admins`, `policy` and `keys` show as "Custom".
The Contracts section should look like a user-friendly apps menu, not a web3 contract platform:

- **One Contracts view.** Installed contracts are apps; contracts that aren't installed show as wireframes under an
  "Available" divider.
- **An inventory on chain** holds each installed contract's label, icon and position.
- **Every contract shares general behaviours**: block explorer, ABI, permissions, the studio.
- **Most contracts open on a friendly view of their data and actions**, like Key entries. The view enriches the data,
  resolving ids to names and addresses to links to other contracts.

## Decisions (Aaron)

- **Approach A:** Aliases stores the display data; the app keeps one list of contract kinds. Plans run in the order
  below.
- **Aliases holds the metadata, one instance per chain.** Everyone with access to a chain sees the same labels, icons
  and arrangement. Later, anyone wanting their own can deploy another Aliases (a clone); not now.
- **Layout** (mockup: [`2026-11-30-contract-apps-mockup.html`](2026-11-30-contract-apps-mockup.html)):
  - Installed apps on top, in Aliases position order. Available kinds below an "Available" divider, as dashed
    wireframes with "+ Install".
  - A toggle at the upper right: **All · Installed · Available**. All is the default and shows both sections.
- **Opening an app** shows only its own view. A **gear (⚙) at the upper right** opens a menu:
  - Rename, icon & position
  - Permissions
  - Read & write
  - Events
  - ABI
  - Block explorer
  - APIs
  - Open in Studio
  - Uninstall

  A contract without its own view opens on Read & write.

## Plan 41 — one list of contract kinds; one Contracts screen

**Kinds** (`packages/app/src/apps/kinds.ts`, one list; the Deploy catalogue's `builtins` folds into it). Each kind has:

- **Identity and look:** `id` (the recipe id: `key-group`, `policy`, `key-entries`, `profile`, `sessions`, `token`,
  `onboarding`, `http-api`), `name`, `type` (the existing `TYPES`: Identity, Access, Token, API, Registry…), `icon`,
  `desc`.
- **The compiled contract.**
- **`alias`** (singles only): the fixed Aliases name the workspace finds it by: `policy`, `keys`, `profile`, `sessions`.
  The user renames what they see through the label (plan 42), never the alias (Claude's call: the workspace finds these
  by name and recipe, e.g. `named(cs, 'policy', 'policy')`).
- **`install(ws, chain, input)`** (optional): a kind whose install needs wiring runs today's flow instead of a bare
  deploy (Claude's call, so goal 1's one install path holds):
  - Policy and Key entries → `setupChain` (the whole bundle: `admins`, `policy`, `keys`, the rule, my entry).
  - Profile and Sessions → `setupIdentity` (`me`, `profile`, `sessions`, and sessions switched on).
  - Key group → `createKeyGroup` (its first key registered in the same submit).
  - Everything else → a plain `ws.install` with `params`.
- **`params(ctx)`:** the constructor arguments the Install form asks for. Defaults are filled from the chain where
  there's one obvious value, for example the chain's `policy` for Key entries, me for a key group's first key, and a
  random salt.
- **`single`:** at most one per chain (`policy`, `key-entries`, `profile`, `sessions`). A single kind already
  installed is not listed as Available.
- **`can(chain)`:** a refusal as copy. Today's rule stays: "Onboarding can only be installed on Root."
- **`summary(ws, c)`:** the short line under an installed app's label, e.g. `3 keys`, `2 members`, `1 rule`,
  `4 routes`. It is read lazily and may be empty.
- **`View`** (optional): its own screen. Plan 41 gives Key entries its view. The others get theirs in plan 43, and
  until then open on Read & write.

Marketplace entries become kinds with their type from the entry, no `View`, and `params` from their ABI's
constructor (today's Deploy form).

**Root's Onboarding** is registered by the node with an empty recipe. Plan 41 changes `node/src/onboarding.ts` to
register it as `builtin:onboarding` (Claude's call: kinds match by recipe, not name). Root picks it up at its next
fresh deploy; until then it shows with the Custom look.

**Not offered as apps** (Claude's call): Aliases (it is the inventory), ChainAccess (chain access, shown under
Permissions), AllowList, and the benchmark contracts (AssetToken, Swap, Pool, OrderBook, Settlement, HashLock,
AtomicSwap). If one of them is installed under a name, it shows as an installed app with the Custom look and opens on
Read & write.

**The Contracts screen** (replaces the "All contracts" grid, the CUSTOM list and the Deploy pane):

- **Installed:** the chain's Aliases entries, each shown with its kind's icon and name.
  - Label = the alias name until plan 42.
  - An entry whose recipe matches no kind gets the Custom look.
- **Available:**
  - every kind that `can` be installed and isn't a `single` already installed;
  - then the marketplace's entries;
  - then a **Create your own** card, which opens today's editor and drafts.
  - The marketplace URL field moves to a small "Marketplace…" link in the Available section.
- **+ Install** opens one dialog: name (default from `defaultName`), the kind's `params`, and Sign with. It installs
  through today's `ws.install`.
- **Toggle:** All / Installed / Available, remembered per browser (localStorage, wrapped in try/catch).
- **The middle column** (the CUSTOM list and "Deploy to first") goes away for Contracts (Claude's call). The grid is
  the list, and an opened app shows `Contracts / <label>` to go back.

**Opening an app:** header with icon and label; the gear at the upper right. Menu items in plan 41:

- **Read & write, Events, ABI, APIs:** today's ContractDetail sections, each shown as its own panel.
- **Block explorer:** the contract's activity: its events, newest first, each with the transaction that produced it
  (hash, sender, block). App-only, from today's `events()` (Claude's call: a scan of every transaction sent to the
  contract needs a new worker route; later. Linking to evm.fun's explorer is out of scope).
- **Permissions:** who can change this contract:
  - the Aliases entry's `access`;
  - for a policy-guarded contract, the `policy` rule `ruleOf(contract, WRITE)` resolved to its key group's name.
- **Open in Studio:** forks the contract's source into a new draft (`Draft.from` = its recipe). A built-in or
  marketplace source the app can resolve opens; otherwise the item is disabled.
- **Uninstall:** removes the Aliases entry. Copy: `The contract stays on the chain; only its entry goes.` It is
  refused for `me`, `admins`, `policy` and `keys` (as `removeKeyGroup` already is), and admin only.
- **Rename, icon & position:** appears in plan 42.

## Plan 42 — display metadata in Aliases

- **Aliases gains** `meta(name) → string` and `setMeta(name, string)`, `onlyAdmin` like `register`.
  - The meta is JSON: `{ label?, icon?, position? }`.
  - `icon` is one of a fixed set of icon ids the app ships.
  - `position` is a number; lower comes first, and missing entries go after the rest in Aliases order.
  - `all()` keeps its shape. Meta is read with one extra call per chain via a `metas()` view returning the meta
    strings in `all()` order (Claude's call; avoids changing the `Alias` struct).
- **Rename, icon & position** (gear) edits them. Moving uses up/down arrows on the opened app (no drag and drop yet).
- Aliases changes, so chains need a fresh deploy (`make clear-local`, `make dev-services`), as plan 38 did.
- **Chains with the old Aliases keep working** (Claude's call): a failed `metas()` read means no metadata. Labels are
  the alias names, and "Rename, icon & position" is hidden. There's no refusal message.

## Plan 43 — the one-off screens become app views

- **Key group** (`admins` and others): members with names from Key entries; Add key and Remove. This replaces the
  Key groups card's per-group rows; the identity card keeps only identity set-up.
- **Key entries:** already its view in plan 41. Groups in its table link to those apps.
- **Policy:** its rules; each target and key group named and linked. Editing rules stays plan 39.
- **Onboarding:** today's OnboardingPage (issue, revoke, codes) as its view.
- **HTTP API:** today's ApiPage as its view. The target contract is linked.
- **Profile, Sessions:** their data read-only (metadata, groups; sessions with expiry), with today's approve/revoke.
- **Token:** balance of me, total supply, Mint (owner).
- **Walkthroughs:** "Key groups across wallets" is rewritten to go through the Key group app (Claude's call).
- **Enrichment rule** for every view: an address that is a listed contract shows its label and links to it; a key with
  a Key entry shows its name.

## Goals across the three

1. Every built-in that can be installed is offered, with one install path.
2. No contract-specific code on the Contracts page itself. Each kind's specifics live in its kind entry and `View`.
3. `admins`, `policy` and `keys` show as Key group, Policy and Key entries, not Custom.

## Non-goals

- Per-user layouts. Possible later as a cloned Aliases.
- Drag and drop reordering.
- Editing policy rules (plan 39).
- A link-out block explorer.
- Uploaded or custom icon images. Only the fixed icon set.

## Anti-goals

- A second inventory contract next to Aliases.
- Branching on alias names in the page, beyond the kept names' uninstall refusal.
- A contract kind's specifics leaking into the shared screens.

## Constraints

- Plan 38's workspace API (`install`, `contracts`, `keyEntries`…) and plan 38c's sign-in behaviour stay.
- Tests one file at a time; no servers on 5173/5174/8080; local only.

## Approaches (Aaron chose A)

- **A. Aliases stores the display data; the app keeps one list of kinds (chosen).** Builds on Aliases, which already
  pins each contract's code by recipe. A new built-in means adding a kind entry.
- **B. Contracts describe themselves** (a `kind()` / display hints on chain). Every contract changes, and third-party
  contracts still need the app's list.
- **C. A separate Inventory contract.** Ruled out by Aaron: Aliases does it.

## Left to the builder

The icon set's exact members, card summary wording, the Install dialog's layout, file layout under `apps/`, and how
ContractDetail's sections are split into panels.

## Addendum: one app per kind; deep links (plan 41b — Aaron, 2026-11-30, approved)

Aaron: "instead of 'admins', it's really 'Key Groups', with 'admins' as an instance"; selecting a row opens that
instance; navigation should use URL query parameters so views can be deep-linked. Applies to **every multi-instance
kind** (Aaron's choice over Key groups only).

- **One card per kind.** A single kind (Key entries, Policy, Profile, Sessions) opens its contract, as before. A
  multi-instance kind (Key group, Token, HTTP API, each marketplace kind) is one card named for the kind — `Key groups`,
  `Tokens`, `APIs` (the market entry's name, pluralised as `<name>s` unless it already ends in s) — with a count
  (`3 groups`, `2 tokens`, `1 API`). Installed entries whose recipe matches no kind are one `Other contracts` app.
- **Available** per kind: a multi-instance kind stays available after one is installed (`+ Install` adds another).
- **A collection app** opens on a table of its instances: Name, Address, the kind's summary, and a `New <kind name>`
  action (the Install dialog). Selecting a row opens the instance's view, breadcrumb `Contracts / Key groups / admins`.
  The gear menu belongs to instance views only.
- **Deep links.** Navigation state lives in the URL query: `s` (section: `contracts`, `chains`, `wallets`,
  `contacts`), `on` (chain id), `app` (kind id for a collection, e.g. `key-group`; the alias for a single; `other` for
  Other contracts), `item` (instance alias), `panel` (gear panel: `permissions`, `read`, `events`, `abi`, `explorer`,
  `apis`). Clicks push history entries; Back/Forward restore. A link to a chain, app or item that doesn't exist falls
  back to the nearest level that does. `chain`, `code`, `approve` and `auto` keep their existing meanings (hence `on`).
- Plan 42's labels, icons and positions are per instance (e.g. rename `admins`); a collection card's look is its kind's.
