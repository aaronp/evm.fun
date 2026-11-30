# Contract studio Implementation Plan (plan 26, t-151 step 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find, edit, compile and install contracts on a chain from the Chain workspace app, and use them from
their page, as the prototype's "Deploy a contract" screen.

**Architecture:** The compiler moves into a shared `@evmb/solc` package. `@evmb/workspace` gains recipes,
local-chain installs (a local ChainAccess/Aliases pair on first install, names copied to the cloud at deploy),
contract reads/writes/events and drafts. `@evmb/app` gains the Deploy view (Marketplace, Create your own), an editor,
and an ABI-driven contract page; the ABI is recovered from the alias's recipe by recompiling.

**Tech Stack:** Bun workspace, TypeScript, React 19 + Vite, viem, webevm/revm-wasm, solc 0.8.38 (soljson in the
browser), CodeMirror 6 + `@replit/codemirror-lang-solidity`.

**Spec:** `docs/superpowers/specs/2026-11-26-contract-studio-design.md` (read it; the prototype is
`design/prototype/Prototype.dc.html`, `studioVm` and the `studio.isMarket` / `studio.isCreate` markup).

## Global Constraints

- Paths are relative to `evm-benchmarks/`. Git root is the parent; commit with `git add <new files>` then
  `git commit --only -m "<msg>" -- <paths>`; messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  Never commit `design/`, `.env.*`, `.run/`, the root `package.json`, `docs/adr/card.json`, `docs/schedule/card.json`.
- No worker change (`packages/node/src` untouched except where a task says so). Never run `wrangler login`/`deploy`.
- Tests: `bun test` inside a package; `packages/web` and `packages/app` one file at a time (the whole web suite
  segfaults Bun, pre-existing). Don't start servers on 5173/5174/8080.
- Workspace refusals (exact): `bad name`, `name taken`, `admin only`, `deployed but not named: <reason>`,
  `names not copied: <reason>`, `bad marketplace index`.
- Alias name rule (Aliases.sol `validName`): 1–32 chars of `a-z`, `0-9`, `-`, not `access-controls`.
- Recipes (exact):
  `builtin:<id>;sha256=<hex>` (hex = sha256 of the contract's creation bytecode bytes),
  `market:<index url>#<id>@<version>;contract=<Solidity name>;sha256=<hex>`,
  `draft:<draft id>;contract=<Solidity name>;sha256=<hex>` (hex = sha256 of the source's UTF-8 bytes, lowercase).
- App copy (exact): `Deploy to <chain>`, `Deploy a contract`, `To <chain>`, `Marketplace`, `Create your own`,
  `All`, `Built-in`, `On this chain`, `This contract's own permissions`,
  `Separate from chain access. Each role starts as just you; change them from the contract afterwards.`,
  `None. Anyone with chain access can use it.`, `Name on this chain`, `Edit source`,
  `You don’t have Deploy permission on <chain>.`, `Deployed “<name>” to <chain>.`,
  `Onboarding can only be installed on Root.`, `Marketplace URL`, `Blank contract`, `Create and edit`,
  `Fork a marketplace contract`, `Start from an existing contract's source.`, `Import compiled`,
  `Upload bytecode and ABI from your own toolchain.`, `Not in this prototype yet`, `Your drafts`, `Compile`,
  `Save draft`, `Read`, `Write`, `Events`, `Call`, `Send`, `No events yet`,
  `The source has changed since this contract was deployed, so its functions can’t be shown.`,
  `This contract’s source isn’t available in this browser.`, `Retry copying names`.
- Token panel note (exact): `Owner starts as you; hand it over with transferOwnership.`

## Review Focus

1. Two installs started together on one local chain (double click, two tabs of the same view) → both land, in
   order, neither dump overwrites the other. Test in Task 3.
2. A marketplace URL that 404s, isn't JSON, or has an entry missing `source` → an inline error in the Marketplace
   and the built-ins still listed. Test in Task 5.
3. Constructor or function inputs typed badly (`abc` for a `uint256`, `-1` for a `uint`, an empty address) → an
   inline error on that form, nothing signed, no thrown render. Test in Task 6.
4. A name with uppercase or spaces, or already used on the chain → `bad name` / `name taken` before any prompt.
   Test in Task 3.
5. Cloud deploy of a local chain whose name copy fails → chain `deployed` with `names not copied: …`, and the
   retry copies only the missing names. Test in Task 4.

---

### Task 1: `@evmb/solc` package; the app serves the compiler

**Files:**
- Create: `packages/solc/package.json` (`@evmb/solc`, `main: src/index.ts`), `packages/solc/src/index.ts`
- Move (git mv): `packages/web/src/solc/{compile,client,worker}.ts` → `packages/solc/src/`; `packages/web/test/solc.test.ts` → `packages/solc/test/solc.test.ts`
- Modify: `packages/web/package.json` (dep `@evmb/solc`), `packages/web/src/pages/Studio.tsx:16-18`, `packages/app/package.json` (deps `@evmb/solc`, `@evmb/contracts`, `codemirror`, `@codemirror/language`, `@codemirror/state`, `@codemirror/view`, `@lezer/highlight`, `@replit/codemirror-lang-solidity` — same versions as web), `packages/app/vite.config.ts` (`publicDir: '../web/public'`)

**Interfaces — Produces:** `@evmb/solc` exports `compile`, `compileFile`, `compileInWorker(source, fileName?)`, types `CompileResult`, `CompiledContract`, `CompileError` (unchanged signatures).

- [ ] Step 1: Move the files, fix imports (`templates.ts` stays in web), add the package and deps; `bun install`.
- [ ] Step 2: Run `cd packages/solc && bun test` — the moved test passes. Run `cd packages/web && bun run build` and `cd packages/app && bun run build` — both succeed; `packages/app/dist/solc/soljson.js` exists.
- [ ] Step 3: Commit `refactor: move the Solidity compiler into @evmb/solc; the app serves it (t-151)`.

### Task 2: Example marketplace with KeyValueStore

**Files:**
- Create: `examples/market/index.json`, `examples/market/KeyValueStore.sol`, `packages/solc/test/kv.test.ts`

**Interfaces — Produces:** `KeyValueStore` (pragma `^0.8.20`, no imports): `set(string key, string value)`,
`get(string key) view returns (string)`, `remove(string key)`, `keys() view returns (string[])`,
`addWriter(address)`, `removeWriter(address)`, `writers() view returns (address[])`;
events `Set(string key, string value, address indexed by)`, `Removed(string key, address indexed by)`,
`Writer(address indexed who, bool added)`. Writers start as `[msg.sender]`; set/remove/add/removeWriter require a
writer (`not a writer`); removing the last writer reverts (`last writer`); `remove` of an absent key reverts
(`no such key`).
`index.json`: exactly the spec's example entry (`id "kv"`, `name "Key–value store"`, `type "Storage"`,
`version "v0.1"`, `roles ["Writer"]`, `desc "Shared string keys and values, with its own writer list."`,
`source "KeyValueStore.sol"`, `contract "KeyValueStore"`).

- [ ] Step 1: Test `kv.test.ts`: compile with `compileFile` (node solc as in `solc.test.ts`), deploy on a webevm node; assert set→get returns the value, `keys()` lists it once after two sets of the same key, `remove` empties it, the `Set` log decodes to `{key, value, by}`, a non-writer's `set` reverts `not a writer`, removing the only writer reverts `last writer`.
- [ ] Step 2: Run it — FAIL (no file). Step 3: write the contract and index. Step 4: PASS.
- [ ] Step 5: Commit `feat: example marketplace with KeyValueStore (t-151)`.

### Task 3: Workspace — recipes, local installs, contracts on local chains

**Files:**
- Create: `packages/workspace/src/recipes.ts`, `packages/workspace/test/install.test.ts`
- Modify: `packages/workspace/src/storage.ts` (`ChainRecord.aliases?: Address` — a local chain's own Aliases), `packages/workspace/src/workspace.ts`, `packages/workspace/src/index.ts`

**Interfaces — Produces:**
```ts
// recipes.ts
export type Recipe =
  | { kind: 'builtin'; id: string; sha256: string }
  | { kind: 'market'; index: string; id: string; version: string; contract: string; sha256: string }
  | { kind: 'draft'; id: string; contract: string; sha256: string }
export function formatRecipe(r: Recipe): string
export function parseRecipe(s: string): Recipe | undefined   // '' or unknown → undefined; index url split at its last '#', version at the last '@'
export function sha256Hex(data: string | Uint8Array): Promise<string> // crypto.subtle; string = UTF-8
export const validName: (s: string) => boolean               // Aliases.sol rule
// Workspace
install(id: string, c: { name: string; abi: Abi; bytecode: Hex; args: unknown[]; recipe: string }): Promise<ContractView>
contracts(id: string): Promise<ContractView[]>               // now also local chains ([] before the first install)
canInstall(id: string): Promise<boolean>                     // local: no `by` or by === me; cloud: access(id).me === 'admin'
```
`params` = `JSON.stringify(args, bigint → decimal string)`.

Behaviour: `install` checks, in order and before any prompt: `validName` (`bad name`), not admin (`admin only`),
name in `contracts(id)` (`name taken`). Then on `serial(…, id)`: **local** — sign as me; on first install apply
`setupTxs(me, nonce)` then the creation then `Aliases.register(name, created, recipe, params, 0x0)` in the local
node (as `service.ts` applies blocks: `node.apply(timestamp, txs)`), check receipts, save the new dump with
`by: me` and `aliases`; **cloud** — creation then register via `client.submit` + `mined`. If the creation mined and
the register reverted: `deployed but not named: <reason>`. A local install re-reads the stored record inside the
queue (so two queued installs build on each other's dump).

- [ ] Step 1: Tests (`install.test.ts`, harness worker): `formatRecipe`/`parseRecipe` round-trip all three kinds, including an index URL containing `@`; `''` → undefined. Local: install MintableToken (`builtin:token;sha256=…`) on a fresh local chain → `contracts(id)` lists `{name:'token', recipe}` and the record has `by === me` and `aliases`; two `install` calls started together both appear; `Token`/`token 2` → `bad name` with no prompt (count prompts in the harness key store); a second `token` → `name taken`; another key's workspace on the same storage → `admin only`. Cloud: on a deployed chain where I'm admin, install lands and lists; a writer (not admin) → `admin only`.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: `cd packages/workspace && bun test` all PASS.
- [ ] Step 5: Commit `feat(workspace): recipes and installs on local and cloud chains (t-151)`.

### Task 4: Workspace — cloud deploy copies names; contract calls, events, drafts

**Files:**
- Modify: `packages/workspace/src/workspace.ts`, `packages/workspace/src/storage.ts`, `packages/workspace/src/index.ts`
- Create: `packages/workspace/test/calls.test.ts`

**Interfaces — Produces:**
```ts
read(id: string, address: Address, abi: Abi, fn: string, args: unknown[]): Promise<unknown>
write(id: string, address: Address, abi: Abi, fn: string, args: unknown[]): Promise<void>  // serial per chain; revert reason thrown
events(id: string, address: Address, abi: Abi, limit?: number): Promise<{ name: string; args: Record<string, unknown>; block: number; tx: Hex }[]> // newest first, default 20
export type Draft = { id: string; name: string; source: string; from?: string; updatedAt: number }
drafts(): Promise<Draft[]>                                   // newest first
saveDraft(d: { id?: string; name: string; source: string; from?: string }): Promise<Draft>
deleteDraft(id: string): Promise<void>
// WorkspaceStorage gains loadDrafts(), saveDraft(d), removeDraft(id); IndexedDB "evmb-workspace" v2 adds store "drafts"
```
Deploy: after `client.createChain` succeeds for a record with `aliases`, in the same key scope read the local
`Aliases.all()` from the sent dump and `register` each name on the new chain's Aliases (one submit; names already
present skipped). On failure: `put` the record `deployed` with `error: 'names not copied: <reason>'` and throw that.
`retryDeploy(id)` also accepts a `deployed` record whose error starts `names not copied` and reruns only the copy
(clearing the error on success). Local `read`/`events` run on the dump (`withNode`); local `write` applies a block
and saves the dump; cloud reads use a short-lived follower (as `contracts`), cloud writes `client.submit` + `mined`.

- [ ] Step 1: Tests: a local chain with two installs, deployed with a code → the cloud `contracts(id)` lists both names with the same targets and recipes; a forced copy failure (stub the register submit to throw once) → record `deployed`, error `names not copied: …`, `retryDeploy` → both names, error cleared, and no duplicate register for a name already copied. `write` KeyValueStore-like `set` (use MintableToken `mint` + `balanceOf` for local and cloud) then `read` returns it; `events` returns the `Transfer` newest first, `limit` respected; a reverting write throws its reason. Drafts: save, update (same id, newer `updatedAt`), list newest first, delete; MemoryWorkspaceStorage covers them.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: workspace suite PASS.
- [ ] Step 5: Commit `feat(workspace): copy names at deploy, contract calls and events, drafts (t-151)`.

### Task 5: App — catalogue: built-ins, marketplace, ABI recovery

**Files:**
- Create: `packages/app/src/studio/catalogue.ts`, `packages/app/src/studio/market.ts`, `packages/app/src/studio/resolve.ts`, `packages/app/test/catalogue.test.ts`

**Interfaces — Produces:**
```ts
// catalogue.ts
export type Item = { key: string; id: string; name: string; type: ContractType; version: string; publisher: string; roles: string[]; desc: string; note?: string; source: 'builtin' | 'market'; entry?: MarketEntry }
export const builtins: Item[]          // token (MintableToken, roles ['Owner'], note = the Token panel note), onboarding
export function items(market: MarketEntry[], marketUrl: string): Item[]  // built-ins first, publisher 'Community' for market entries
export function onChain(item: Item, installed: ContractView[]): boolean   // builtin: recipe id; market: same index url + id; onboarding: alias 'onboarding'
export function defaultName(id: string, taken: string[]): string          // slug of id; 'kv', 'kv-2', 'kv-3' …
export function installable(item: Item, chain: ChainRecord): string | undefined // reason or undefined; onboarding off root → 'Onboarding can only be installed on Root.'
// market.ts
export type MarketEntry = { id: string; name: string; type: string; version: string; roles: string[]; desc: string; source: string; contract?: string }
export function parseIndex(json: unknown): MarketEntry[]                  // throws 'bad marketplace index'
export function loadIndex(url: string, f?: typeof fetch): Promise<MarketEntry[]>
export function loadSource(url: string, e: MarketEntry, f?: typeof fetch): Promise<string> // source resolved against url
// resolve.ts
export type Resolved = { abi: Abi } | { missing: true } | { changed: true } | { none: true } // none: empty/unknown recipe
export function resolveAbi(c: ContractView, d: { drafts: Draft[]; compile: (src: string) => Promise<CompileResult>; marketUrl: string; f?: typeof fetch }): Promise<Resolved>
```
Unknown market `type` maps to `Custom` (`contracts/view.ts` `TYPES`). `resolveAbi`: builtin → compare the sha256
of the package bytecode; market → fetch source, compare sha256, compile, pick `contract`; draft → this browser's
draft with the same id, else the current marketplace's entries whose source has that sha256; no source →
`missing`; hash mismatch → `changed`. Compile results cached in memory by sha256.

- [ ] Step 1: Tests with a stub `fetch` and stub `compile`: `parseIndex` accepts the example `index.json` and rejects `{}`, an entry without `source`, a non-array; `loadIndex` on a 404 / non-JSON rejects (the UI shows it); `items` lists built-ins plus entries; `onChain`; `defaultName('kv', ['kv'])` = `kv-2`, `defaultName('Key Value!', [])` = `key-value`; `installable(onboarding, local chain)` = the Onboarding copy; `resolveAbi` returns `abi` for a matching market recipe, `changed` when the fetched source differs, `abi` for a draft found only in the marketplace by hash, `missing` when neither has it, `none` for `''`.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS (`cd packages/app && bun test test/catalogue.test.ts`).
- [ ] Step 5: Commit `feat(app): contract catalogue, marketplace index and ABI recovery (t-151)`.

### Task 6: App — Deploy a contract (Marketplace tab) and the Deploy action

**Files:**
- Create: `packages/app/src/studio/DeployPage.tsx`, `packages/app/src/studio/AbiForm.tsx` (inputs for an ABI function or constructor; parses with viem types; returns args or an inline error), `packages/app/test/deploy.test.tsx`
- Modify: `packages/app/src/contracts/ContractsPage.tsx` (local chains list contracts too; the local "Deploy this chain to add contracts." empty state goes), `packages/app/src/App.tsx` (Contracts panes: browse | deploy | editor | detail; `Deploy to <chain>` action in the second tier, disabled with the reason when `!canInstall`), `packages/app/src/contracts/view.ts` (type `Storage` etc. from the prototype's `TYPES`)

Layout and copy follow the prototype's `studio.isMarket` markup: header, segmented tabs, chips (`All` + types
present), cards (tile, name, `<type> · <version>`, desc, publisher badge, `On this chain`), side panel (tile, name,
`<type> · <version> · <publisher>`, desc, own-permissions box with the roles note, role chips, constructor inputs
from `AbiForm`, `Name on this chain` defaulting via `defaultName`, `Edit source` for market items, the reason when
not installable, `Deploy to <chain>`). A `Marketplace URL` field under the chips (default `VITE_MARKET_URL`,
remembered in `localStorage` `evmb-app-market`, try/catch). A market item's deploy compiles its source first.
After install: notice `Deployed “<name>” to <chain>.` and its detail opens. One install at a time (button busy).
Errors inline (workspace refusals verbatim).

- [ ] Step 1: Tests (renderToString, stub context as other app tests): the header and tabs; chips `All`, `Token`, `Access`, `Storage` with a stub market; Onboarding on root shows `On this chain`; on a local chain its panel shows `Onboarding can only be installed on Root.` and a disabled deploy; not admin → `You don’t have Deploy permission on <chain>.`; `AbiForm` for `(string,string)` renders two inputs; its parser returns an error for `abc` as `uint256`, `-1` as `uint8`, `''` as `address`, and args for good input; a market load error renders inline next to the built-in cards.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS per file, and `bun run build`.
- [ ] Step 5: Commit `feat(app): Deploy a contract — marketplace, built-ins, install (t-151)`.

### Task 7: App — Create your own and the editor

**Files:**
- Create: `packages/app/src/studio/CreateTab.tsx`, `packages/app/src/studio/EditorPage.tsx`, `packages/app/src/studio/editor.ts` (CodeMirror setup and the theme, adapted from `packages/web/src/pages/Studio.tsx`, colours from the app's `theme.ts`), `packages/app/test/editor.test.tsx`
- Modify: `packages/app/src/studio/DeployPage.tsx` (the second tab), `packages/app/src/App.tsx`

Create your own: `Blank contract` card (draft name field, `Create and edit` → a new draft with a starter source
`contract <PascalName> { }` under `// SPDX-License-Identifier: MIT` and `pragma solidity ^0.8.20;`, then the
editor); `Fork a marketplace contract` (a picker of market items → a new draft with that source and
`from: <market recipe prefix>`); `Import compiled` with `Not in this prototype yet`; `Your drafts` (name, updated
time; open, delete). Editor: CodeMirror, `Compile` (via `compileInWorker`; saves the draft), errors with line
numbers (click jumps to the line), contract picker when several, constructor `AbiForm`, `Name on this chain`,
`Save draft`, `Deploy to <chain>` (recipe `draft:<id>;contract=…;sha256=…`), back to the Deploy view.

- [ ] Step 1: Tests: the Create tab shows the three cards and `Your drafts` with a stub draft; `Not in this prototype yet` on Import; the editor pane with a stub compile result shows the error list with `line 3`, the contract picker for two contracts, and the deploy button disabled until a compile succeeds; the starter source for `Revenue share` contains `contract RevenueShare`.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS per file; `bun run build`.
- [ ] Step 5: Commit `feat(app): create your own — drafts and the Solidity editor (t-151)`.

### Task 8: App — the contract page; retry copying names

**Files:**
- Modify: `packages/app/src/contracts/ContractDetail.tsx`, `packages/app/src/App.tsx`, `packages/app/src/chains/ChainDetail.tsx` (a `names not copied` error shows `Retry copying names`, calling `retryDeploy`)
- Create: `packages/app/test/contract-page.test.tsx`

ContractDetail: header as today plus `Recipe` (the market source URL as a link for market recipes); then by
`resolveAbi`: `abi` → `Read` (view/pure functions: `AbiForm`, `Call`, result inline, decoded) and `Write`
(nonpayable: `AbiForm`, `Send`, busy while signing, revert reason inline), then `Events` (latest 20 via
`events`, decoded name + args, block; `No events yet`); `changed` / `missing` → the exact copy, no functions;
`none` → today's read-only detail. Payable functions are not listed. Onboarding on root keeps its page.

- [ ] Step 1: Tests: with a stub ABI of KeyValueStore, `Read` lists `get`, `keys`, `writers`; `Write` lists `set`, `remove`, `addWriter`, `removeWriter`; events render `Set` with its args; `changed` shows the changed copy and no `Read`; ChainDetail for a deployed record with `error: 'names not copied: x'` shows `Retry copying names`.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS per file; `bun run build`.
- [ ] Step 5: Commit `feat(app): contract page — read, write, events (t-151)`.

### Task 9: Docs, board, risks

- [ ] Step 1: `packages/app/README.md`: the studio loop (local chain → install → page; marketplace URL; drafts; serving `examples/market` locally e.g. `bunx serve examples/market` and pasting its URL). `packages/workspace/README.md`: recipes, `install`, local Aliases and the name copy, `read`/`write`/`events`, drafts, the refusals. `examples/market/README.md`: the `index.json` format.
- [ ] Step 2: Risks (`docs/risks/risks.md`, new entries): soljson cold compile; marketplace source is untrusted (EVM only); mutable recipe URLs; draft-deployed contracts viewable only where the draft or a published copy is; the unused local ChainAccess/Aliases pair after deploy. Board (`docs/board/board.md`): a t-151 child card for this step in Doing with an unticked browser check. Regenerate: `node_modules/.bin/agile card|badge docs/board/board.md docs/board`, `node_modules/.bin/risk-register card|badge docs/risks/risks.md docs/risks`.
- [ ] Step 3: Commit `docs: contract studio — READMEs, risks, board (t-151)`.
