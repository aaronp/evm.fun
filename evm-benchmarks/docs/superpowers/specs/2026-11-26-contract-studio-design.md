# Contract studio: find, edit and install contracts on a chain — design (t-151, step 3)

Follows `2026-11-25-shared-chains-contracts-design.md` (plan 25). Same packages: `@evmb/workspace` (UI-free
library), `@evmb/app` (the Chain workspace app, local only, http://localhost:5174), worker `packages/node`, contracts
`packages/contracts`. Studio today lives in `packages/web` (`pages/Studio.tsx`, `solc/`). Visual reference:
`design/prototype/Prototype.dc.html`, the "Deploy a contract" screen (`studioVm`) and its Create your own tab.

## Intent

Aaron wants a mini IDE for iterating quickly on contracts, the "tables" of a chain "database". The loop is:
make a local chain, install a built-in contract or one from a marketplace, or load one, edit it, compile it and
deploy it; then use it from its page. The first thing to try with it is a `KeyValueStore` contract. Later, the same
loop will be used to try out the indexer that serves a deployed chain's contract data over HTTP (not yet designed).

Today the app can list a chain's named contracts but not add one; Studio exists only in the benchmark web app,
deploys to the benchmark chains and remembers its deployments in the browser.

## Goals

1. **Deploy a contract** (prototype: Contracts › `Deploy to <chain>`) with two tabs, `Marketplace` and
   `Create your own`, exactly as the prototype lays them out.
2. **Marketplace.** Cards from two sources, filtered by type chips (`All` plus the types present):
   - **Built-in:** contracts shipped in `packages/contracts` (publisher `Built-in`).
   - **A remote marketplace:** an `index.json` at a URL (e.g. a GitHub repo's raw path) listing `.sol` files.
   Cards show name, `<type> · <version>`, description, a publisher badge and `On this chain` when the chain already
   has one from the same source. Selecting a card fills the side panel: description, the contract's own roles
   (prototype copy), constructor inputs, `Name on this chain`, `Edit source` and `Deploy to <chain>`.
3. **Create your own.** `Blank contract` (a draft name, then the editor with a starter source; the alias is asked
   for at deploy, not here), `Fork a marketplace
   contract` (the editor with that contract's source), and `Your drafts` (reopen a draft). `Import compiled` stays
   the prototype's "Not in this prototype yet" card.
4. **Editor.** Solidity source with highlighting, `Compile` (errors listed with their line), choose the contract
   when a file has several, and deploy the compiled contract to the selected chain.
5. **Install = deploy + name.** A deploy sends the contract creation, then registers it in the chain's `Aliases`
   under its name with a recipe recording where its source came from. It then shows in Contracts.
6. **Contract page.** For any contract whose ABI the app can recover: its read functions (inputs, `Call`, result),
   its write functions (inputs, `Send`, which signs a tx) and its recent events. Onboarding on root keeps its page.
7. **Local chains first.** All of this works on a local chain (in this browser, no cloud), and on a deployed chain
   I'm admin of.

## Non-goals (this step)

The indexer and HTTP routes. Publishing a draft to the marketplace repo (Aaron pushes files himself). Import
compiled. Payable calls and sending value. Deployers who aren't the chain admin. Removing or renaming an installed
contract. Contract upgrades. Per-contract role management UI. The prototype's Contacts, Escrow, Approvals and other
catalogue contracts (they arrive through the marketplace as they're written). Changing the web app's Studio
behaviour. A worker change.

Deliberate departures from the prototype (my calls): the side panel adds constructor inputs and `Edit source`;
`Blank contract` opens the editor instead of `Create and deploy`; `Fork` is built (the prototype marks it "not yet");
`Your drafts` is added; the editor has no mockup and follows Studio's layout in the prototype's pane.

## Anti-goals

- A contract shown as installed when it isn't on the chain, or a deploy reported as done when the name wasn't
  registered.
- Silently overwriting an installed contract: `Aliases.register` updates an existing name, so the app must refuse
  a name that's taken before signing.
- An ABI shown for a contract that doesn't match the source it was deployed from.
- Bookkeeping in the app that duplicates what the chain says. Drafts (work in progress) are the exception.

## Direction (Aaron), which this step must not work against

- Contracts are the tables; data and access logic live in them; indexers aggregate and serve HTTP routes.
- Iterate quickly: local chains, built-in contracts, a marketplace hosted as `.sol` files at a repo URL, and
  load/edit/deploy in the app.
- The indexer comes next, and will be tried out in this same app.

## Approaches

How the compiler and editor reach the app (Aaron, 2026-11-26: **A**):
- **A. Move the compiler into a small shared package** (`@evmb/solc`: today's `solc/compile.ts`, `client.ts`,
  `worker.ts`), used by both apps; the CodeMirror editor component is copied into the app (styles differ). One
  compiler to maintain; Studio keeps working.
- B. Copy the compiler into the app. Quicker; two copies drift.
- C. Link out to the web app's Studio. Least work, but not the prototype's flow, and it targets benchmark chains.

Where a deployed contract's ABI comes from (Aaron, 2026-11-26: **A**):
- **A. The recipe records the source; the app recompiles from it** and caches the result in this browser. Nothing
  new on chain. A contract deployed from an unpublished draft is fully viewable only in the browser holding that
  draft, until it's published.
- B. Store the ABI on chain beside the alias. Readable anywhere; a large write per deploy and an Aliases change.

Contract page content (my proposal, accepted by Aaron): read functions, write functions and recent events.

## What exists today (that this builds on)

- `Aliases` (per chain): `register(name, target, recipe, params, access)` (admin only; name is `a-z0-9-`, 1–32
  chars, not `access-controls`; target must have code; **re-register overwrites**), `remove`, `all()`.
- `Workspace.contracts(id)` reads `Aliases.all()` for deployed/shared chains (short-lived follower; root via
  `onRoot`). The app's `contracts/` view maps `onboarding` to the Onboarding template, others to `Custom`.
- **A local chain is an empty genesis dump.** `ChainAccess` and `Aliases` are only created at cloud deploy, by the
  two `setupTxs` the worker requires (`checkSetup`: exactly two creations by the signer, applied on top of the dump).
  So a local chain has no `Aliases` to register names in.
- The worker accepts contract creations only from `canDeploy` keys (admin + deployers).
- `packages/web/src/solc`: `compileInWorker(source, fileName)` → `{ contracts: {file, name, abi, bytecode}[],
  errors: {severity, message, line?}[] }`; soljson (~10 MB) and OpenZeppelin sources (~1.8 MB) are fetched from
  `public/solc` and `public/oz`; only `@openzeppelin/contracts/` imports resolve.
- `packages/web/src/pages/Studio.tsx`: CodeMirror 6 + `@replit/codemirror-lang-solidity`, a theme built on CSS vars,
  templates (`MintableToken.sol`, `FixedSupplyToken.sol`, `AtomicSwap.sol`), constructor args via `abi/args.ts`.

## Design

### Compiler (`@evmb/solc`, new package)

Move `compile.ts`, `client.ts`, `worker.ts` from `packages/web/src/solc` unchanged in behaviour; web imports them
from the package. The soljson and `oz` assets stay where they are; the app serves the same files (Vite `publicDir`
or a copy step — builder's call, no duplicate in git). `templates.ts` stays in web.

### Recipes (my calls)

`Aliases.recipe` is a string:
- `builtin:<id>;sha256=<hex of its creation bytecode>` — a contract from `packages/contracts` (ABI from
  `@evmb/contracts`); a rebuilt contract with different bytecode no longer matches.
- `market:<index url>#<id>@<version>;contract=<Solidity name>;sha256=<hex of the .sol source>`.
- `draft:<draft id>;contract=<Solidity name>;sha256=<hex of the source>`.

The source hash is sha256 of the file's UTF-8 bytes, the same for drafts and marketplace files. A `draft:` recipe
whose draft isn't in this browser is resolved by looking its sha256 up among the current marketplace's sources
(fetched and hashed, cached by URL), so a draft becomes viewable everywhere once the same file is published (my call).

`params` holds the constructor arguments as JSON. To show a contract's page the app resolves its recipe: a built-in
from the package; a marketplace entry by fetching its source and compiling; a draft from this browser. If the
fetched or drafted source's sha256 doesn't match, the page says the source has changed since deploy and shows no
functions (anti-goal: a mismatched ABI). An empty recipe (e.g. root's `onboarding`, registered by the bootstrap
script) keeps today's name mapping. Compile results are cached in this browser by sha256.

### Marketplace index (my call)

`index.json` at the marketplace URL:

```json
{ "contracts": [ { "id": "kv", "name": "Key–value store", "type": "Storage", "version": "v0.1",
  "roles": ["Writer"], "desc": "…", "source": "KeyValueStore.sol", "contract": "KeyValueStore" } ] }
```

**`KeyValueStore`** (Aaron, 2026-11-26): string keys and values; `set(key, value)`, `get(key)`, `remove(key)`,
`keys()`; events `Set(key, value, by)` and `Removed(key, by)`. Its own writer list, separate from chain access,
starting as the deployer, with `addWriter`/`removeWriter`/`writers()`, used from the contract page's Write list.
It's the first contract to try, and later the indexer's test case.

`source` is relative to the index URL; `contract` picks the contract in the file (default: the last one). Hosted
ABIs, if present, are ignored (the app compiles). The URL comes from `VITE_MARKET_URL`, can be changed in the
Marketplace tab, and is remembered in this browser. A fetch or parse failure shows inline in the Marketplace and
leaves the built-ins listed. The repo gets an example marketplace under `examples/market/` (`index.json` plus a
`KeyValueStore.sol` with a `Writer` role), so pointing at its raw GitHub path works once pushed.

### Built-ins (my call)

- **Token** (`MintableToken`, type `Token`, roles `Owner`: it's `Ownable`, one owner who mints; the panel says
  `Owner` starts as you and can be handed over with `transferOwnership`).
- **Onboarding** (type `Access`): shown as `On this chain` on root; not installable elsewhere in this step (its
  codes only mean something on root), with the reason on its panel.

### Workspace (`@evmb/workspace`)

- **Local chains get their own ChainAccess and Aliases on first install (my call).** The first install on a local
  chain applies a `setupTxs` pair to the local dump, so a local chain is read like any other. The record keeps the
  local `Aliases` address. At cloud deploy nothing changes in what the worker receives: the dump (now holding the
  installed contracts and the local pair) plus a fresh setup pair, which becomes the chain's real `ChainAccess` and
  `Aliases`. Then, in the same key scope, `create` copies the local `Aliases.all()` into the new `Aliases` with one
  `register` per name (same targets, recipes, params). If the copy fails the chain is `deployed` with
  `error: names not copied: <reason>`. `retryDeploy` gains that branch (today it accepts only `unfinished`): on a
  deployed chain with that error it reruns only the copy, skipping names already present; ChainDetail offers its
  retry for that state too. The local pair stays in state,
  unused. No worker change.
  - Consequence: a contract that stored the local `ChainAccess` address itself (rather than `access = 0`, "the
    chain's") keeps pointing at the unused local one. Built-ins and the example don't; noted as a risk.
- **A local chain's owner (my call).** The first install records `by = me` on the local record (as cloud deploy
  does). Installing and cloud deploy by another key are refused before signing (`admin only` /
  the existing `Deployed by another key` handling), and the app shows `You don’t have Deploy permission on <chain>.`
- `install(id, c: { name, abi, bytecode, args, recipe }): Promise<ContractView>`: validates the name with
  Aliases' rule (`bad name`), refuses a taken name (`name taken`) and a non-admin (`admin only`) before signing,
  then sends the creation and the `register` on that chain's serial queue. Local: applied to the dump and saved.
  Cloud: `client.submit`, both mined, reverts surfaced. If the creation lands and the register fails, the error says
  so (`deployed but not named: <reason>`).
- `contracts(id)` also works for local chains (reads the local dump; empty before the first install).
- `read(id, address, abi, fn, args)`, `write(id, address, abi, fn, args)` and `events(id, address, abi, limit)`
  for the contract page, on local (dump) and cloud (follower / `client.submit`) chains. Writes use the serial queue.
- Drafts: `drafts()`, `saveDraft({ id?, name, source, from? })`, `deleteDraft(id)` in this browser's workspace
  storage (not per key; they're code, not access state).

### App (`@evmb/app`)

- **Contracts second tier** gains the prototype's `Deploy to <chain>` action (disabled with the prototype's reason
  when I'm not admin: `You don’t have Deploy permission on <chain>.`).
- **Deploy a contract** view: prototype layout, header `Deploy a contract` / `To <chain>`, the two-tab segmented
  control, type chips, cards, side panel. `Name on this chain` defaults to the template id, deduplicated
  (`kv`, `kv-2`, …). Constructor inputs are generated from the ABI. After deploy: notice
  `Deployed “<name>” to <chain>.` and the contract's page opens (prototype).
- **Editor** view: CodeMirror with the Studio theme, `Compile`, error list, contract picker, constructor inputs,
  `Name on this chain`, `Deploy to <chain>`, `Save draft`. Drafts autosave on compile.
- **Contract page** (`ContractDetail`): header as today plus `Recipe` (source link for marketplace entries);
  `Read` and `Write` function lists generated from the ABI, results inline; `Events` (latest 20, decoded).

## Risks

- soljson is ~10 MB: the first compile is slow on a cold cache. Built-in and marketplace deploys need a compile
  only for marketplace entries; built-ins don't.
- A marketplace URL is untrusted code that the user deploys to their own chain; it runs only in the chain's EVM
  (no app code is executed from it). The index and source are shown before deploy.
- Recipes point at mutable URLs; the sha256 check catches changes but can't recover the old ABI.
- Draft-deployed contracts are only fully viewable in the browser with the draft.
- Local chains carry an unused ChainAccess/Aliases pair after cloud deploy; a contract that captured the local
  ChainAccess address checks the wrong list (see Workspace).

## Verifying

`make app` + `make dev-services`: create a local chain, install Token, mint and read a balance; point the
marketplace at `examples/market/` served locally, install KeyValueStore, set and get a key, see the event; fork it,
edit, compile, deploy as a draft; deploy the local chain to the cloud and see the same contracts there.

## Left to the builder

How the app serves soljson/oz; editor layout proportions within the prototype's panes; the second-tier list
grouping for new types; error copy where the prototype has none; whether `events` reads via `eth_getLogs` on the
local node/follower or the worker's API.
