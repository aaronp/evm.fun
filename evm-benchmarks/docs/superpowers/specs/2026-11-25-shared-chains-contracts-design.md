# Shared chains, chain access and contracts — design (t-151, step 2)

Follows `2026-11-25-onboarding-codes-design.md` (plan 24, step 1). Same packages: `@evmb/workspace` (UI-free
library), `@evmb/app` (the new Chain workspace app, local only on http://localhost:5174), worker `packages/node`,
contracts `packages/contracts`. Visual reference: `design/prototype/Prototype.dc.html`.

## Intent

Step 1 made a chain something you create in your browser and deploy with a code. But the only chains the app
shows are ones created in this browser. Root, where the admin's Onboarding contract lives, is followed behind
the scenes and never shown, and Onboarding is a standalone nav page rather than a contract on root, as the
prototype has it. Nobody can give anyone else access to a chain, so "Shared with you" can't happen.

This step makes the model visible and usable by two people:
- chains you didn't create show up in Chains ("Shared with you") when you add them explicitly by id (or a link
  carrying the id) and your key can read them;
- the owner of a deployed chain can say who has access (read or write) by pasting an address;
- a chain's contracts are listed as in the prototype's Contracts view, with Onboarding as a contract on root
  whose detail is today's Onboarding page.

## Goals

1. **Shared chains.** A remote chain can be added by a link `<app>?chain=<id>` or by pasting an id. If my key can
   read it, it's added to Chains with the badge `Shared with you` and remembered in this browser. Nothing is added
   automatically, root included: the admin adds `root` by id like any other chain. A shared chain can be removed
   from this browser.
2. **Chain access (owner only).** On a chain I'm admin of, a "Who has access" section lists the readers and writers,
   adds one by pasting an address with Read or Write, removes one, and offers `Copy link` (`?chain=<id>`). Each
   change is a real `ChainAccess` transaction on that chain.
3. **Contracts.** A `Contracts` nav item (prototype: "Chains › Contracts") shows the selected chain's named
   contracts as the prototype's cards. Root's `onboarding` is shown as the prototype's Onboarding template, and
   opening it shows today's Onboarding page. The standalone `Onboarding` nav item goes.

## Non-goals (this step)

Contacts, groups and the contact picker (a pasted address stands in; contacts are the next step). Deploying
contracts from the app (Studio, "Deploy to <chain>"). Contract list/grid/carousel view modes, search and filter.
Contracts across all chains at once. Discovery of chains without a link (worker index, contacts). Invite codes
on `ChainAccess`. The "deployer" role. `setReadOpen`. Transferring a chain's admin. Changing evm.fun.

## Anti-goals

- Showing a chain as accessible when my key can't read it, or hiding a refusal behind an empty list.
- The app removing my own access, or the chain's admin, by accident: the admin isn't listed as a removable
  member, and removing myself as a writer/reader isn't offered (I'm the admin on chains where this section shows).
- Any access state kept off chain: who can read or write is only what `ChainAccess` says.

## Direction (Aaron, 2026-11-25), which this step must not work against

- Smart contracts are the tables inside deployed chain databases. The data model and access logic live in the
  contracts, with as little app or worker bookkeeping as possible. Indexers aggregate across chains and serve the
  results as HTTP routes.
- Listing "my chains" comes later, from the deploy flow: redeeming an access code will go through an onboarding
  contract that also creates the onboarded user in a Contacts contract, and so on. Until then a chain is added
  explicitly by its id, and this browser's per-key list is the only bookkeeping. It is temporary and is replaced
  by that contract data.
- Later, users get **write** but not **read** on the chain holding the deploy codes, so they submit their own
  redeem transaction while only admins can read its contracts. That needs a ChainAccess where writers aren't
  readers, plus a migration of the deployed root; it is not in this step.
- Contracts may move between chains later. Chain-wide ACLs (read, write, deploy) and per-contract rules both stay.

## Approaches (how a chain you didn't create reaches your list)

- **A. Link or pasted id (chosen, Aaron, 2026-11-25).** The owner sends `?chain=<id>`; the app checks it can read
  the chain and remembers it. Explicit only (Aaron, 2026-11-25). Small, and it reuses following, which
  already works. Cost: a new device starts with an empty list until links are reopened.
- B. An indexer over every chain's ChainAccess answering "chains for this address". Considered and deferred:
  listing will come from the onboarding and contacts contracts instead (Aaron, 2026-11-25).
- C. Through contacts. The right long-term home, several steps away.

And whether to include giving access (Aaron, 2026-11-25): **yes, minimal**, a pasted address only, Read or Write,
so a link can be used by a second person. Contacts and access contracts are the next iteration.

## What exists today (that this builds on)

- Every chain is created with `ChainAccess` (admin, readers, writers; `addReader`/`removeReader`/`addWriter`/
  `removeWriter`, `readers()`/`writers()`, `canRead`/`canWrite`, `admin()`) and `Aliases`
  (`all()` → `{name, target, recipe, params, access}[]`). `GET /chains/<id>` info gives their addresses
  (`RemoteChainInfo.access`, `.aliases`).
- The worker refuses reads (follower boot, sync) when `ChainAccess.canRead(signer)` is false, and txs when
  `canWrite` is false.
- `Workspace.follower(id)` / `follow(id)` open a new Follower (a full local copy synced from the worker) for a
  `deployed` record, signing as `me`; there's no per-chain cache. Root has its own private cached copy (`onRoot`),
  used for `isIssuer` and `codes()`.
- Two signed worker requests answer access questions without a follower: `GET /chains/<id>` (`client.info`) returns
  404 `no such chain` for an unknown id and 403 for a key that can't read it; `GET /chains/<id>/nodes`
  (`client.nodes`) returns `admin`, `readOpen` and `members: {address, role: 'admin'|'writer'|'reader', deploy}[]`.
- On root, `Aliases` has `onboarding` → the Onboarding contract (registered by `ensureOnboarding`).
- `ChainRecord` (`@evmb/workspace` storage) has `status: 'local'|'unfinished'|'deployed'` and `by?` (deployer key).

## Design

### Workspace (`@evmb/workspace`)

- `ChainRecord.status` gains `'shared'`: a remote chain added to this browser. A shared record has id, name, desc
  (local labels, editable via `renameChain`), `createdAt`, no dump, and `by` = the key that added it.
  **Shared records are per key** (my call): `chains()` lists a `shared` record only when `by === me`, so switching
  key never shows chains the new key hasn't opened. If a key later loses access, opening the chain shows
  `Your key can’t read this chain any more.` with `Remove from this browser` (my call).
- `openShared(id: string, name?: string): Promise<ChainRecord>`: validates the id (`root` or the lowercase-UUID
  format), checks that I can read it with `client.info(id)` (no follower; 404 → `no such chain`, 403 →
  `no access to this chain`), and stores a `shared` record. Name defaults to `Root` for root, otherwise `Chain <first 8 of id>`. Adding an id that's
  already in the list returns the existing record (a chain I created and deployed stays `deployed`).
- `forget(id)`: removes a `shared` record from this browser (only `shared`; local chains are not deleted by this).
- `access(id): Promise<{ admin: Address; members: {address, role: 'writer'|'reader'}[]; me: 'admin'|'writer'|'reader' }>`
  from `client.nodes(id)` (no follower). One entry per address with its highest role (my call); `me` is my highest
  role, and `reader` when only `readOpen` lets me read.
- `grant(id, address, 'read'|'write')`: one tx, `addReader` or `addWriter`, on that chain, signed as `me` (nonce
  from `client.nonce`, sent with `client.submit`, as `rootTx` does for root). Adding Write for a reader leaves their
  reader entry (harmless: writers can read). Adding a role they already have is refused before signing:
  `already a reader` / `already a writer`.
- `revoke(id, address)`: removes every role the address has (`removeWriter` and/or `removeReader`, one tx each,
  sent in sequence as one action). Refuses the chain's admin (`can’t remove the admin`) and `me`.
- A bad address (not `0x` + 40 hex) throws `bad address` before signing. Txs on one chain go one at a time.
  `removeWriter` also drops the deploy role; deployers are a non-goal, so no warning (my call).
- `contracts(id): Promise<ContractView[]>`: `Aliases.all()` read with an `eth_call` →
  `{ name, address, recipe, params, access }`. For root it goes through `onRoot`. For any other chain it opens a
  follower, reads, and disposes it (`ponytail:` note: a per-chain follower cache when this gets slow). UI-free;
  the app maps names to templates.
- Reasons (exact strings): `bad chain id`, `no such chain` (worker 404), `no access to this chain` (worker 403),
  `bad address`.

### Worker (`packages/node`)

No changes. An unknown id already returns 404 `no such chain` (router.ts, before auth), and a non-reader 403 on
`GET /chains/<id>`. A test pins both if none does.

### App (`@evmb/app`)

- **Chains list and picker** follow the prototype: two sections, `Your chains` and `Shared with you` (empty text
  `Nothing shared with you yet`), shared rows with the `Shared with you` badge and its blue dot.
- **Open a chain.** An `Open a chain…` action beside `New chain` opens a dialog with a `Chain id` field. On success
  the chain is selected with a notice `Added “<name>”.` Refusals map to copy:
  - `bad chain id` → `That isn’t a chain id.`
  - `no such chain` → `There’s no chain with that id.`
  - `no access to this chain` → `Your key can’t read that chain. Ask its owner to add you.`
- **Link.** Opening the app with `?chain=<id>` opens that dialog pre-filled (nothing is added without a click), and
  `chain` is removed from the URL, as `?code=` is.
- **Shared chain detail.** General (local name and description, editable, plus `Remove from this browser`), and a
  header line `You: Admin|Writer|Reader` from `access(id).me`. A shared chain's Deployment section is replaced by a
  line `Shared with you. It lives in the cloud.` (builder may take the prototype's copy for shared chains if it has
  it).
- **Who has access** (on any deployed or shared chain where `access(id).me === 'admin'`, **except root**: root's
  readers can brute-force codes (R62), so root access stays a script step, my call): the prototype's Chain
  access layout, minus contacts and groups. It has rows per address: short address, a `Read`/`Write` badge, and
  `Remove`. The admin's row is shown as `Admin` with no Remove. An `Add` row has an address field, a Read/Write
  select and an `Add` button. `Copy link` copies `<app>?chain=<id>`. Errors are inline (`That isn’t an address.`
  for `bad address`; otherwise the revert reason). One signing action runs at a time.
- **Contracts.** A `Contracts` nav item under Chains with the selected chain's count. Its view is the prototype's
  "contracts: browse" cards (name, `<type> · <chain name>`, description, permission badge, short address), plus
  its second-tier list (`All contracts N`, grouped by type). Mapping:
  - alias `onboarding` → the prototype's Onboarding template: type `Access`, desc from the template, badge
    `Own rules · 1 role`;
  - any other alias → type `Custom`, its alias name, no description, badge `Chain access`.
  - No chain selected → `Choose a chain to see its contracts.` A local (not deployed) chain →
    `Deploy this chain to add contracts.` A chain I can't read isn't in the list.
- **Contract detail.** Opening Onboarding shows today's Onboarding page (issue, codes, revoke), with its header
  `Access · <chain name>`. For a root reader who isn't an issuer it shows the existing
  `Only people with this contract’s Issuer role can see its codes.` and no issue form. Opening any other contract shows its name, address, recipe and params read-only.
- **Nav.** The standalone `Onboarding` item is removed. The issuer path is Chains › Root › Contracts › Onboarding,
  or Contracts with Root selected.

## Risks

- A shared list lives in this browser only (new device = empty until links are reopened). Recorded on the board
  card; contacts will carry it later.
- Each shared chain is a follower (a full local copy). Root and a handful of chains are fine; many large chains
  would cost memory and sync time. Note in the risks register if not already covered.
- Adding a reader is permanent until removed, and the chain's whole state becomes readable to them. The UI says
  `Read` means they can see everything on this chain.

## Verifying with two people

The app and worker are local, so a `Copy link` is a `localhost` link. Acceptance is two keys on one machine: the
owner in one browser profile, the second person in another (separate storage), both against `make dev-services`.

## Left to the builder

Exact layout details where the prototype's Chain access screen depends on contacts (take its row and badge
styles); the second-tier list grouping when there's only one type; copy for the "no access any more" and
`already a …` states if the prototype has better wording.
