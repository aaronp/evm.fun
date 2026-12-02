# Split the chain workspace out into mychain.dev

Date: 2026-12-02 · Board: `evm-benchmarks/docs/board/refactor.md`, whose existing card **t-01 "extract a 'mychain.dev'
project"** becomes this work's epic · Target repo: https://github.com/aaronp/mychain.dev.git (empty)

## Intent

The chain workspace app (`packages/app`), its wallets and everything under it grew up inside evm-benchmarks, beside the EVM
benchmarks and the evm.fun playground. It is now its own product. Move it into a clean `mychain.dev` repo whose package
structure says what each part is for, so that:

- the **signing interface** can be published and consumed by wallets (welive.here, simple wallet, in-browser wallet);
- each **domain** concern (the chain engine, the deployed node's storage, the Solidity bundle) is its own package with one
  responsibility;
- **runtime hosts are implementation details**: Cloudflare Workers / Durable Objects are one host of a remote node, beside
  which a Bun.serve / Elysia host will sit later;
- the repo builds the app and serves it on **GitHub Pages**.

## Goals

- A `mychain.dev` repo with the package layout below, every package's tests green, the app building and deploying to Pages.
- `@mychain/signer`, `@mychain/wallet-local`, `@mychain/wallet-window` publish-ready (build, exports, `files`, versions),
  depending on nothing but `viem` and each other.
- Nothing Cloudflare-specific outside `node-cloudflare`.
- `evm-benchmarks/docs/board/refactor.md` tracks every ticket under epic t-01 with rationale and a definition of done;
  issues found on the way become cards.

## Non-goals (this move)

- **No redesign.** Code moves and is renamed; behaviour is unchanged. The one structural change is splitting `@evmb/node`
  along seams that already exist (only `worker.ts`, `doSql.ts`, `wrangler.jsonc` and the deploy scripts touch Cloudflare).
- Moving business logic out of the app's UI, and the domain CRUD APIs (e.g. KeyEntries / KeyGroups built from a
  `SessionSigner` by a factory, hiding the web3 nature) — recorded as backlog cards, done later.
- Actually publishing to npm (outward-facing; done when Aaron says), and pushing to GitHub (Aaron does it).
- Refactoring evm.fun to depend on mychain.dev. It keeps its copy and diverges (accepted).
- Carrying git history over. mychain.dev starts at an import commit; evm-benchmarks stays the record.

## Anti-goals

- A package that exists "for later" with nothing in it (no empty Elysia host, no interface with one implementation).
- New abstractions invented during the move.
- Breaking evm.fun: nothing in evm-benchmarks changes except docs (this spec, the board).

## Approaches considered

1. **Fresh copy, restructured — chosen.** Copy the packages into the new layout, rename `@evmb/*` → `@mychain/*`, split
   `node`, drop benchmark-only contracts, get tests and Pages green. Simple and fast; history stays behind.
2. **History carried over** (`git filter-repo` the paths, then restructure). Keeps blame, but the paths moved a lot over
   741 commits (docs relocated, packages renamed), so the filter is fiddly; slow for history few will read.
3. **Restructure in place first, then lift.** Would change evm.fun, which is to be left alone.

## Target layout

```
mychain.dev/
  packages/
    signer           @mychain/signer           signing interfaces, wallet protocol, scope, conformance     [published]
    wallet-local     @mychain/wallet-local     in-browser wallet                                           [published]
    wallet-window    @mychain/wallet-window    popup wallet link                                           [published]
    keys             @mychain/keys             key vault (passkey / passphrase / none)                     (from @evmb/keys)
    contracts        @mychain/contracts        Solidity bundle + artifacts the app uses                    (from @evmb/contracts)
    chain            @mychain/chain            EVM engine, block store, Sql port, follower                 (from @evmb/node)
    protocol         @mychain/protocol         wire types + NodeClient shared by clients and servers       (from @evmb/node)
    server           @mychain/server           runtime-neutral router + service (Request → Response)       (from @evmb/node)
    node-cloudflare  @mychain/node-cloudflare  Worker / Durable Object, DO Sql adapter, wrangler, deploy   (from @evmb/node)
    solc             @mychain/solc             in-browser compiler worker                                  (from @evmb/solc)
    workspace        @mychain/workspace        the API layer, as it is today                               (from @evmb/workspace)
    app              @mychain/app              the React app → GitHub Pages                                (from @evmb/app)
  examples/          simple-wallet, welive, market
  docs/              board, adr, risks, superpowers specs/plans
  .github/workflows/ pages.yml
```

### Splitting `@evmb/node` (by its current import graph)

| Package | Files | Why there |
|---|---|---|
| chain | `node.ts`, `store.ts`, `sql.ts`, `follower.ts`, `followerStore.ts`, `live.ts` | the chain itself and its persistence port; used by the browser (local chains, follower) and every host |
| protocol | `client.ts`, `api.ts`, `sessions.ts`, `auth.ts`, `acl.ts`, `onboarding.ts`, `words.ts` | what a client and a server must agree on; `workspace` re-exports from here today |
| server | `service.ts`, `router.ts` | the remote node's behaviour, independent of where it runs |
| node-cloudflare | `worker.ts`, `doSql.ts`, `wrangler.jsonc`, `scripts/` (deploy, bootstrap, dev-services, e2e, throughput), `soak.ts` | the Cloudflare host |

`client.ts` imports types from `store.ts`, and `follower.ts` imports `client.ts`; so `chain` ↔ `protocol` has a cycle at
the type level. The builder resolves it with the least movement (e.g. the shared types move to whichever package is
lower), not a new abstraction. The exact file placement is the builder's, within the responsibilities above; tests move
with the files they cover.

### Contracts

Keep what the app, workspace, node and examples compile against: ChainAccess, Aliases, AllowList, Onboarding, HttpApi,
KeyGroup, KeyEntries, Profile, Session, Policy, SignedActions, MintableToken (the app's "Token" kind), and the interfaces
and bases they import (IPolicy, IAllows, IHttpApi, Guarded). Drop OrderBook, Swap, Pool, Settlement, HashLock,
AtomicSwap, AssetToken; tests or scripts that only exercise those (e.g. throughput workloads) stay behind.
*(Claude's call)* The engine's main tests (`node.test.ts`, `workload.ts`, `soak.ts`) are built on `AssetToken`: it moves
with them as a test fixture of `chain` (`test/fixtures/`, compiled for the tests only, not exported by
`@mychain/contracts`), so the tests move unchanged.
`@openzeppelin/contracts` and `solc` stay as the build's dependencies.

### Left behind in evm-benchmarks (unchanged)

`core`, `cli`, `web`, `assets`, `htlc`, `orderbook`, `pool`, `swap`, `approaches/*`, `REPORT.md`, `results/`, the
`welive.here/` nested repo (its own repo, out of scope), `design/` (git-ignored mockups).

## The app build and Pages

- Today `packages/app` takes its `publicDir` from `../web/public`, which `packages/web/build.ts` fills with
  `soljson.js` and the OpenZeppelin sources. In mychain.dev the app gets its own copy step (same files, same paths) so it
  no longer reaches into a sibling.
- `vite.config` keeps `base: './'` and HashRouter, so it serves under `https://aaronp.github.io/mychain.dev/`.
- `.github/workflows/pages.yml` follows the current one: Bun 1.3.13, `bun install --frozen-lockfile`, the tests (with the
  R11 crash retry), the app build with `VITE_NODE_URL` from a repo variable, upload `packages/app/dist`.
- Tests run one file at a time as now (per-package `test` scripts).

## The live worker

- **mychain.dev owns the Cloudflare worker** (`evm-chain-node`, `cloud.mychain.dev`, DO `ChainDO`); deploys happen from
  `node-cloudflare` from now on. evm-benchmarks keeps its deploy path for now (dropping it is a later card); its copy of
  the app may break as the protocol moves — accepted, no wire-compatibility guard.
- Nothing is in production: all remote data may be cleared. So the worker's name, DO class and migrations may stay as
  they are (no reason to churn them), and nothing needs migrating.
- **New: `make clear-remote`** in mychain.dev wipes the deployed chains, then redeploys and re-bootstraps root, so the
  remote is fresh. *(Claude's call, builder to verify)*: the least-code way is deleting the worker (`wrangler delete`
  drops its Durable Objects and their data) and running the existing deploy + bootstrap; if that doesn't clear the DO
  storage, a `deleted_classes` migration followed by re-adding the class does. No new endpoint. It asks for
  confirmation unless `CONFIRM=1`.

## Publishing the repo

*(Claude's call)* The local repo is `/Users/aaron/dev/sandbox/mychain.dev`, a sibling of chain-perf, with
`git remote origin` set to the GitHub URL. Aaron pushes to github.com/aaronp/mychain.dev (default branch **`master`**), sets Pages → Source "GitHub Actions" and the
`NODE_URL` repo variable. The builder's job ends at a local repo with every test green, `vite build` green and the
workflow file in place (triggering on `master`), plus a short handoff checklist of those steps.

## Docs

- mychain.dev gets `docs/board/board.md`, `docs/adr/decisions.md`, `docs/risks/risks.md` (the `@pritzlaff/*` tools as
  dev dependencies). ADRs and risks are copied over whole, because code comments cite their ids (e.g. ADR-0049, R101);
  benchmark-only entries are left in place, not pruned.
- This work is tracked on **`evm-benchmarks/docs/board/refactor.md`** (Aaron's board, created for it). It already has
  one card, **t-01 "extract a 'mychain.dev' project"** (Backlog): that card becomes the epic, gets the rationale and a
  definition of done, and every task card (`parent: t-01`) and every issue found on the way is added beside it.
  Cards follow `board.md`'s format (`id`, `parent`, `tags`, `history`, a ```` ```md ```` rationale block and a
  ```` ```dod ```` checklist).
- *(Claude's call)* When the move is done, the cards still open (the later work) are copied to mychain.dev's
  `docs/board/board.md`, so later work is tracked in the repo it happens in; `refactor.md` stays as this epic's record.

## Decided by Aaron

- Option 1 (fresh copy, restructured); evm.fun keeps its copy and diverges, maybe depending on mychain.dev later.
- Single-responsibility packages with minimal APIs; Cloudflare is a host, an Elysia host comes later.
- The API layer is for smart-contract management (deploy contracts, submit transactions, batching); domain concerns
  (KeyEntries, KeyGroups CRUD) get their own clear interfaces later, possibly built from a `SessionSigner`. Not now.
- No major redesign now; keep the form in mind.
- Work is tracked on `refactor.md` with rationale and a definition of done per card.
- mychain.dev owns the Cloudflare worker; remote data may be cleared; a `clear-remote` Makefile target is wanted.
- Aaron does the push; default branch `master`.

## Left to the builder

- Exact file placement within the four node packages, and how the chain/protocol type cycle is broken.
- Which tests and scripts follow benchmark-only contracts and stay behind.
- Package `exports` for the internal packages (source-only is fine; only the three published ones need `dist`).
