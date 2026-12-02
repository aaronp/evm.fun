# mychain.dev Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local `mychain.dev` repo holding the chain workspace app and everything under it, in single-responsibility `@mychain/*` packages, every test green and the app building for GitHub Pages.

**Architecture:** Fresh copy out of `chain-perf/evm-benchmarks` (no history), restructured while copying: `@evmb/*` → `@mychain/*`, `@evmb/node` split into `chain` / `protocol` / `server` / `node-cloudflare`, benchmark-only contracts left behind. Behaviour is unchanged; only imports, package manifests, paths and build wiring change.

**Tech Stack:** Bun 1.3.13 workspaces (isolated linker), TypeScript, viem, webevm / revm-wasm, solc + OpenZeppelin, React + Vite, Cloudflare Workers / Durable Objects (wrangler).

**Spec:** `evm-benchmarks/docs/superpowers/specs/2026-12-02-mychain-dev-split-design.md` — read it before any task.

## Global Constraints

- Source: `/Users/aaron/dev/sandbox/chain-perf/evm-benchmarks` (`SRC` below). Target: `/Users/aaron/dev/sandbox/mychain.dev` (`DST`), `git init -b master`, `origin` = `https://github.com/aaronp/mychain.dev.git`. **Never push**; Aaron pushes.
- `DST` is outside the session sandbox's write area: the first write there prompts for permission. Don't work around it.
- Nothing in `SRC` changes except `docs/board/refactor.md` (card status) and this plan. evm.fun keeps working.
- No behaviour change, no new abstractions. Code moves, imports are rewritten, manifests and build wiring adapt. A test may change only its import lines (and fixture paths).
- Package names: `@mychain/{signer,wallet-local,wallet-window,keys,contracts,chain,protocol,server,node-cloudflare,solc,workspace,app}`. No `@evmb/` string anywhere in `DST` when done.
- Pinned versions as in `SRC/package.json`: `viem ^2.58.1`, `revm-wasm 0.3.1`, `webevm 0.9.1`, `@types/bun ^1.4.4`; `bunfig.toml` `[install] linker = "isolated"`; root `tsconfig.json` copied as is.
- **Copy source is `DST/_import/`** (git-ignored; Aaron's one-off `import.sh` copied `packages/{signer,wallet-local,wallet-window,keys,contracts,node,solc,workspace,app}` and `examples/` there, without node_modules/dist/.wrangler/.run/.env*). Cross-repo copies from `SRC` are refused by the permission gate: every "Copy: `SRC/…`" below means *move from `DST/_import/…`* with `mv`/`cp` inside DST. Read `SRC` freely (baseline, reference).
- Tests run **one file at a time** (Bun 1.3.13 crashes tearing down workers, risk R11): `for f in $(find packages/<p> -name '*.test.ts*' -not -path '*/node_modules/*'); do bun test "$f" || echo "FAIL $f"; done`.
- Each task moves its card on `SRC/docs/board/refactor.md` to Doing when it starts and Done when it ends (history line `- Doing @ <ISO time>` / `- Done @ <ISO time>`), and adds a Backlog card (`parent: t-01`) for any issue found and not fixed. Commit in `DST` with `git commit --only -- <paths>`; message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Baseline: before Task 1, run each package's tests in `SRC` once and record failures in the Task 1 report; a test failing in `SRC` may fail the same way in `DST` (note it), but no new failure.

## Review Focus

1. **A benchmark contract still referenced** (`AssetToken`, `OrderBook`, `Swap`, `Pool`, `Settlement`, `HashLock`, `AtomicSwap`) outside `chain/test/fixtures` → Task 2 Step 5 and Task 8 Step 2 grep for them.
2. **The worker bundle under `workerd` conditions** (signer's exports resolve `src` for `workerd`) → Task 4 Step 4 builds it.
3. **The studio compiling in the built app**: `soljson.js` and OpenZeppelin sources must be in `packages/app/dist` after the publicDir change → Task 6 Step 4 checks the files exist.
4. **A stray `@evmb/` import or a path reaching into a sibling repo** (`../web/public`, `../../evm-benchmarks`) → Task 8 Step 2 greps.
5. **`make clear-remote` wiping the live chains without confirmation** → Task 7 Step 1 checks it refuses without `CONFIRM=1` / a typed `yes`.

---

### Task 1: Repo skeleton and the signing packages

**Files:**
- Create: `DST/package.json`, `DST/bunfig.toml`, `DST/tsconfig.json`, `DST/.gitignore`, `DST/README.md`
- Copy: `SRC/packages/{signer,wallet-local,wallet-window,keys}` → `DST/packages/…`

**Interfaces:**
- Produces: workspace root (`"workspaces": ["packages/*"]`, `"type": "module"`, `"private": true`, `name: "mychain.dev"`); `@mychain/signer`, `@mychain/wallet-local`, `@mychain/wallet-window` (manifests unchanged: they are already publish-ready), `@mychain/keys` (renamed from `@evmb/keys`, `main: src/index.ts`).

- [ ] **Step 1:** Record the SRC baseline (see Global Constraints) for every package this plan moves.
- [ ] **Step 2:** `git init -b master DST`, `git remote add origin https://github.com/aaronp/mychain.dev.git`. Root `package.json` with the root devDependencies `@types/bun ^1.4.4` and `"scripts": { "test": "bun test" }`; `bunfig.toml`, `tsconfig.json` copied; `.gitignore`: `node_modules`, `dist`, `.wrangler`, `.run`, `.env*`, `.dev.vars`, `design/`, `packages/app/public`.
- [ ] **Step 3:** Copy the four packages; in `keys/package.json` rename to `@mychain/keys`. `bun install`.
- [ ] **Step 4:** Run each package's tests one file at a time. Expected: same as baseline.
- [ ] **Step 5:** README: one paragraph on what mychain.dev is, the package table from the spec, `bun install`, how to run tests (one file at a time). Commit `chore: skeleton, signer, wallets and keys`.

### Task 2: Contracts bundle

**Files:**
- Copy: `SRC/packages/contracts/{build.ts,index.ts,README.md,package.json,*.test.ts}` and only the kept `src/*.sol` → `DST/packages/contracts/`
- Create: `DST/packages/chain/test/fixtures/AssetToken.sol` + its compiled `AssetToken.json` (used by Task 3)

**Interfaces:**
- Produces: `@mychain/contracts` exporting `Contract` and exactly `ChainAccess, Aliases, AllowList, Onboarding, HttpApi, KeyGroup, KeyEntries, Profile, Session, Policy, MintableToken` (plus `SignedActions` if `index.ts` exports it today); the `.sol` bases they import (IPolicy, IAllows, IHttpApi, Guarded, SignedActions, …) kept as sources.

- [ ] **Step 1:** Copy the kept sources: start from the export list above and add each file their `import` lines reach (follow transitively). Drop OrderBook, Swap, Pool, Settlement, HashLock, AtomicSwap, AssetToken.
- [ ] **Step 2:** Rename to `@mychain/contracts`; trim `index.ts` and `build.ts`'s contract list to the kept set. `bun run build` regenerates `artifacts/`. Expected: compiles, no warnings new vs SRC.
- [ ] **Step 3:** Copy `SRC/packages/contracts/src/AssetToken.sol` to `DST/packages/chain/test/fixtures/` and its artifact `SRC/packages/contracts/artifacts/AssetToken.json` beside it (copied, not rebuilt; it's a test fixture).
- [ ] **Step 4:** Run the contracts tests one file at a time. Expected: baseline. A test that exercises only a dropped contract stays behind (list it in the report).
- [ ] **Step 5:** `grep -rwE "OrderBook|Swap|Pool|Settlement|HashLock|AtomicSwap|AssetToken" DST/packages/contracts --exclude-dir=node_modules` → no hits. Commit `feat: contracts bundle`.

### Task 3: `@mychain/chain` and `@mychain/protocol`

**Files (from `SRC/packages/node/src`):**
- `DST/packages/chain/src/`: `node.ts`, `store.ts`, `sql.ts`, `follower.ts`, `followerStore.ts`, `live.ts`, `index.ts`
- `DST/packages/protocol/src/`: `client.ts`, `api.ts`, `sessions.ts`, `auth.ts`, `acl.ts`, `onboarding.ts`, `words.ts`, `index.ts`
- Tests: the `SRC/packages/node/test/*` that cover these files go with them (`node`, `store`, `follower*`, `live*`, `root-identity`? → read each test's imports to place it); `workload.ts`, `bunSql.ts`, `ChainAccess.v*.json` go where their users are; `soak.ts` → `chain/scripts/soak.ts`.

**Interfaces:**
- Consumes: `@mychain/contracts`, `@mychain/signer`.
- Produces: `@mychain/chain` and `@mychain/protocol`, `main: src/index.ts`, each `index.ts` re-exporting its files as `SRC/packages/node/src/index.ts` does today. One direction only: `chain` → `protocol` or `protocol` → `chain`, never both. Today `client.ts` imports types from `store.ts` and `follower.ts`/`followerStore.ts`/`live.ts` import `client.ts`: break the cycle by moving the store *types* `client.ts` needs (e.g. `StoredBlock`, `SerializedBlock`) into `protocol` (wire types), with `chain/store.ts` importing them from there. Record the final direction in the report.
- `workload.ts` imports `AssetToken` from `./fixtures/AssetToken.json` instead of `@evmb/contracts`, and keeps exporting `wasm` (Task 4's tests import it — move that `wasm` export to a small `test/wasm.ts` helper in `server` if that's where its users are).

- [ ] **Step 1:** Copy the files, rewrite imports (`@evmb/contracts` → `@mychain/contracts`, cross-package `./x` → `@mychain/chain` / `@mychain/protocol`). Manifests with the deps each file needs (viem, webevm, revm-wasm, contracts, signer).
- [ ] **Step 2:** `bun install`; `bunx tsc --noEmit -p .` at DST root (or per package). Expected: no errors in `chain`/`protocol`.
- [ ] **Step 3:** Run their tests one file at a time. Expected: baseline.
- [ ] **Step 4:** Commit `feat: chain and protocol packages`.

### Task 4: `@mychain/server` and `@mychain/node-cloudflare`

**Files:**
- `DST/packages/server/src/`: `service.ts`, `router.ts`, `index.ts` + the router/service tests (`router-*.test.ts`, `service*.test.ts`, `api.test.ts` if it tests the router)
- `DST/packages/node-cloudflare/`: `src/worker.ts`, `src/doSql.ts`, `wrangler.jsonc`, `scripts/{deploy,bootstrap,dev-services,e2e,throughput}.ts`, `README.md`
- `DST/Makefile`

**Interfaces:**
- Consumes: Task 3's packages.
- Produces: `@mychain/server` (runtime-neutral; no `cloudflare:` import); `@mychain/node-cloudflare` with `wrangler.jsonc` keeping worker `evm-chain-node`, route `cloud.mychain.dev`, DO class `ChainDO`, migration tag `v1` exactly. Makefile targets (paths updated, recipes otherwise as SRC): `app`, `wallet`, `test`, `dev-services`, `dev-services-status`, `dev-services-stop`, `clear-local`, `e2e-node`, `deploy`, `soak-node`, `throughput-node` (throughput only if its workload survived Task 3), the `@pritzlaff/project` block's `adr`, `risks`, `agile`.

- [ ] **Step 1:** Copy, rewrite imports, manifests (`wrangler` dev dependency only in node-cloudflare). Scripts read `.env.local` / `.env.live` and write `.run/` relative to the DST root as SRC did relative to its root (check each script's path joins).
- [ ] **Step 2:** `grep -rn "cloudflare:" DST/packages --exclude-dir=node_modules` → only `node-cloudflare`.
- [ ] **Step 3:** Run server tests one file at a time. Expected: baseline.
- [ ] **Step 4:** Worker bundle: `bun build packages/node-cloudflare/src/worker.ts --conditions workerd --target browser --external cloudflare:workers --outdir $TMPDIR/wb` (or `bunx wrangler deploy --dry-run --outdir $TMPDIR/wb` from `node-cloudflare`). Expected: succeeds.
- [ ] **Step 5:** `make dev-services` then `make e2e-node` (needs Task 5's workspace e2e script; if Task 5 isn't done, run `bun packages/node-cloudflare/scripts/e2e.ts` alone). Expected: passes; `make dev-services-stop`. Commit `feat: server and cloudflare host`.

### Task 5: `@mychain/solc` and `@mychain/workspace`

**Files:**
- Copy: `SRC/packages/solc` → `DST/packages/solc`; `SRC/packages/workspace` → `DST/packages/workspace` (src, test, scripts)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: `@mychain/solc`, `@mychain/workspace` with the same exports as today. `workspace/src/index.ts`'s two `from '@evmb/node'` re-export lines point to the package that now holds each name (`ApiError, matchRoute, serveApi…` and `MAX_SESSION_S, parseSessionRequest…` are in `protocol` unless Task 3 placed them elsewhere).

- [ ] **Step 1:** Copy, rename, rewrite imports. `solc.test.ts` drops its benchmark-contract case only if that case compiles a dropped contract (keep the test file).
- [ ] **Step 2:** Run solc and workspace tests one file at a time. Expected: baseline.
- [ ] **Step 3:** With `make dev-services` running, `bun packages/workspace/scripts/e2e-onboarding.ts` passes. Commit `feat: solc and workspace`.

### Task 6: The app and the examples

**Files:**
- Copy: `SRC/packages/app` (no `dist`) → `DST/packages/app`; `SRC/examples/{simple-wallet,welive,market}` → `DST/examples/`
- Create: `DST/packages/app/build-statics.ts`
- Modify: `DST/packages/app/vite.config.ts`, `DST/packages/app/package.json`

**Interfaces:**
- Consumes: every earlier package.
- Produces: `@mychain/app`, scripts `"statics": "bun build-statics.ts"`, `"predev"`/`"prebuild": "bun build-statics.ts"`, `"dev"`, `"build"` as today. `build-statics.ts` does what `SRC/packages/web/build.ts` does before its `build()`: empty `public/`, copy solc's `soljson.js` to `public/solc/soljson.js` and `@openzeppelin/contracts` to `public/oz/@openzeppelin/contracts` with the same filter. `vite.config.ts`: `publicDir: 'public'` (default; drop the line), everything else unchanged (alias, `base: './'`, `optimizeDeps`, worker format).

- [ ] **Step 1:** Copy, rename, rewrite imports; add `solc` and `@openzeppelin/contracts` to the app's devDependencies (build-statics reads them).
- [ ] **Step 2:** Examples: fix any import or path that pointed into `SRC` (serve scripts, tests).
- [ ] **Step 3:** Run app and example tests one file at a time. Expected: baseline.
- [ ] **Step 4:** `bun run --cwd packages/app build`. Expected: succeeds; `packages/app/dist/solc/soljson.js` and `packages/app/dist/oz/@openzeppelin/contracts/token/ERC20/ERC20.sol` exist.
- [ ] **Step 5:** `make dev-services`, `make app`, open it: create a local chain, open the studio, compile a contract (soljson loads). Stop services. Commit `feat: app and examples`.

### Task 7: `make clear-remote`

**Files:**
- Create: `DST/packages/node-cloudflare/scripts/clear-remote.ts`
- Modify: `DST/Makefile`

**Interfaces:**
- Consumes: `scripts/deploy.ts` (deploy + root bootstrap, reads `.env.live`).
- Produces: `make clear-remote` = `bun packages/node-cloudflare/scripts/clear-remote.ts`: prints what will be destroyed (worker `evm-chain-node` and every chain on it), asks for a typed `yes` unless `CONFIRM=1`, then `wrangler delete --name evm-chain-node --force` and runs the deploy script.

- [ ] **Step 1:** Write `test/clear-remote.test.ts` covering the guard only: with no `CONFIRM` and stdin answering `no`, the script exits non-zero and spawns nothing (inject the spawner: `clearRemote({ confirm, ask, run })` exported from the script, `run` recording calls).
- [ ] **Step 2:** Run it, see it fail; implement; run it, see it pass.
- [ ] **Step 3:** Do **not** run it against the live worker. In the report, state how to verify by hand (Aaron runs `make clear-remote`, then `curl https://cloud.mychain.dev/health` and the app shows only the fresh root chain). Note: if Cloudflare keeps DO storage after `wrangler delete`, the fallback is a `deleted_classes` migration (spec) — leave a Backlog card if unverified. Commit `feat: make clear-remote`.

### Task 8: Docs, Pages workflow, final check

**Files:**
- Create: `DST/.github/workflows/pages.yml`, `DST/docs/{adr/decisions.md,risks/risks.md,board/board.md}`, `DST/AGENTS.md`, `DST/HANDOFF.md`
- Modify: `DST/package.json` (devDependencies `@pritzlaff/{adr,agile,risk-register,project}` at SRC's versions)

**Interfaces:**
- Produces: `pages.yml` as `SRC/../.github/workflows/pages.yml` but: on push to `master` (no path filter), no `working-directory`, build `bun run --cwd packages/app build` with `VITE_NODE_URL: ${{ vars.NODE_URL }}`, upload `packages/app/dist`, same Bun version and R11 retry loop.

- [ ] **Step 1:** Copy `decisions.md` and `risks.md` whole (and regenerate cards per the README of `@pritzlaff/project` if the tools need them). `board.md`: the open (non-Done) cards of `SRC/docs/board/refactor.md`, ids kept.
- [ ] **Step 2:** Final greps, each expecting no hits: `grep -rn "@evmb/" DST --exclude-dir=node_modules`; `grep -rnE "\.\./web/|evm-benchmarks" DST/packages DST/examples --exclude-dir=node_modules`; the benchmark-contract grep from Task 2 over `DST/packages DST/examples` excluding `chain/test/fixtures`.
- [ ] **Step 3:** Full run: every package's tests one file at a time, `bun run --cwd packages/app build`, the worker bundle from Task 4. Expected: all green (baseline failures noted).
- [ ] **Step 4:** `AGENTS.md`: packages and what each is for (the spec's table), commands (`bun install`, per-file tests, `make app`, `make dev-services`, `make deploy`, `make clear-remote`), the rule that only `node-cloudflare` touches Cloudflare. `HANDOFF.md`: Aaron's steps — `git push -u origin master`; Settings → Pages → Source "GitHub Actions"; repo variable `NODE_URL` = `https://cloud.mychain.dev`; optional `make clear-remote`.
- [ ] **Step 5:** `DST/_import/` is empty of anything still needed (every package and example moved): delete it and its `.gitignore` line. Commit `docs: adr, risks, board, pages workflow`.
