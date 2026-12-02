---
title: Keep project docs as markdown next to the code
status: accepted
date: 2026-11-19
tags: process
decision: md
---

## Goal
Keep tasks, risks and decisions current without a separate tool.

## People
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| upkeep | Easy to keep current | 5 | Higher = less effort. |
| review | Reviewed with the code | 4 | Higher = shows up in pull requests. |

## Solution: md — Markdown in the repo
| criterion | score |
| --- | --- |
| upkeep | 4 |
| review | 5 |

## Solution: wiki — Team wiki
| criterion | score |
| --- | --- |
| upkeep | 3 |
| review | 1 |

## Decision
Markdown in the repo (docs/board, docs/risks, docs/adr): it changes in the same commit as the code it describes.

---
title: Build our own sequencer + EVM rather than tuning Besu
status: accepted
date: 2026-11-19
tags: architecture
decision: own
---

## Goal
Find an architecture that settles Solidity-compatible transactions (tuned for ERC-20s) at 1,000+ TPS, and can also be shipped as a zero-install browser playground.

## Hypothesis
A single-writer sequencer with signatures checked in parallel ahead of it, feeding one hot execution loop that runs blocks in batches, can reach 1k TPS on one machine. A tuned general-purpose node is bounded by its mempool, consensus and per-block overhead.

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| headroom | Throughput headroom | 5 | Higher = more room to reach and exceed 1k TPS. |
| browser | Runs in the browser | 4 | Higher = the same architecture can be the zero-install playground. |
| control | Control over the pipeline | 4 | Higher = we can change sequencing, verification and execution freely. |
| realism | Real-chain realism | 2 | Higher = numbers transfer to a production node. |
| effort | Effort to first number | 3 | Higher = less work. |

## Solution: own — Own sequencer + EVM (webevm/revm), TS/Bun
| criterion | score |
| --- | --- |
| headroom | 5 |
| browser | 5 |
| control | 5 |
| realism | 2 |
| effort | 3 |

## Solution: both — Generic harness + tuned Besu and own sequencer
| criterion | score |
| --- | --- |
| headroom | 4 |
| browser | 4 |
| control | 4 |
| realism | 5 |
| effort | 1 |

## Solution: besu — Single tuned Besu node only
| criterion | score |
| --- | --- |
| headroom | 2 |
| browser | 1 |
| control | 2 |
| realism | 5 |
| effort | 4 |

## Decision
Own sequencer + EVM. Besu doesn't need to be the node, but it must stay benchmarkable: the harness only takes signed transactions, and a JSON-RPC approach (06) can point at Besu or anvil later. See the design: evm-benchmarks/docs/superpowers/specs/2026-11-19-evm-benchmarks-design.md.

---
title: Benchmark input is N pre-signed raw transactions
status: accepted
date: 2026-11-19
tags: architecture, benchmark
decision: rawtx
---

## Goal
Compare any implementation (ours, webevm, anvil, Besu) on identical input.

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| neutral | Engine neutral | 5 | Higher = no implementation is favoured by the input format. |
| fair | Fair comparison | 4 | Higher = every implementation does the same work. |
| simple | Simple adapter | 3 | Higher = less code per implementation. |

## Solution: rawtx — Signed RLP raw transactions (eth_sendRawTransaction shape)
| criterion | score |
| --- | --- |
| neutral | 5 |
| fair | 5 |
| simple | 4 |

## Solution: calls — Engine-specific calls (e.g. direct EVM runCall)
| criterion | score |
| --- | --- |
| neutral | 1 |
| fair | 2 |
| simple | 5 |

## Decision
N signed raw transactions, generated and signed before the clock starts. Approaches implement setup / submit / awaitSettled / call / dispose and nothing else.

---
title: TypeScript on Bun for harness, approaches and playground
status: accepted
date: 2026-11-19
tags: tooling
decision: ts
---

## Goal
One language for the CLI benchmark, the approaches and the browser playground.

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| browser | Same code runs in the browser | 5 | Higher = less duplication with the playground. |
| reuse | Reuses starter projects | 3 | Higher = more of chain-as-a-service / nanochain reusable. |
| raw | Raw single-thread speed | 3 | Higher = faster hot loop. |

## Solution: ts — TypeScript / Bun
| criterion | score |
| --- | --- |
| browser | 5 |
| reuse | 5 |
| raw | 3 |

## Solution: jvm — JVM (disruptor, Besu-adjacent)
| criterion | score |
| --- | --- |
| browser | 1 |
| reuse | 1 |
| raw | 4 |

## Solution: rust — Rust (revm native, wasm for browser)
| criterion | score |
| --- | --- |
| browser | 3 |
| reuse | 1 |
| raw | 5 |

## Decision
TypeScript on Bun. revm is still reachable as wasm through webevm/revm.

---
title: Treat architectural trade-offs as separate, comparable approaches
status: accepted
date: 2026-11-19
tags: architecture, process
decision: approaches
---

## Goal
State roots, durability, signature checking, parallel execution and the success bar each trade throughput and latency for something. Show those costs rather than picking one up front.

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| insight | Shows the cost of each choice | 5 | Higher = the report explains what each sacrifice buys. |
| effort | Effort | 2 | Higher = less work. |

## Solution: approaches — One package per approach, with declared trade-offs
| criterion | score |
| --- | --- |
| insight | 5 |
| effort | 3 |

## Solution: upfront — Decide each question once, build one architecture
| criterion | score |
| --- | --- |
| insight | 1 |
| effort | 5 |

## Decision
evm-benchmarks/approaches/NN-name packages, each with a README and a `tradeoffs` declaration (evm, stateRoot, log, sigVerify, execution) that the report shows as columns. 1k TPS is a target line, not a gate.

---
title: Settlement means executed in a block with a receipt
status: proposed
date: 2026-11-19
tags: benchmark
decision: receipt
---

## Goal
One definition of "settled" used for TPS and latency across all approaches.

## People
- Claude — author
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| comparable | Comparable across approaches | 5 | Higher = every approach can report it. |
| meaningful | Meaningful as settlement | 4 | Higher = closer to irrevocable. |

## Solution: receipt — Executed, receipt available
| criterion | score |
| --- | --- |
| comparable | 5 |
| meaningful | 3 |

## Solution: durable — Executed and durably logged
| criterion | score |
| --- | --- |
| comparable | 2 |
| meaningful | 4 |

## Decision
Receipt available. Durability is shown as a trade-off column (`log`) instead (approach 04). Signing is excluded from timing. Runs that fail final-state verification report no TPS.

---
title: Which EVM engine backs the sequencer
status: proposed
date: 2026-11-19
tags: architecture, engine
---

## Goal
Fastest EVM that stays Solidity-compatible and runs in the browser.

## People
- Claude — author
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| speed | Execution speed | 5 | Higher = more TPS. |
| bundle | Browser bundle size | 2 | Higher = smaller. |
| fit | Supports trusted sender + manual mining | 4 | Higher = less glue code. |

## Solution: webevm — webevm default engine (@ethereumjs/evm)

## Solution: revm — webevm/revm (revm-wasm)

## Solution: ejs — @ethereumjs/vm directly

## Decision
Open. Settled by spike t-01 and approaches 02 vs 05.

## Notes
Spike t-01 (`evm-benchmarks/spike/webevm.test.ts`, webevm 0.9.1, Bun 1.3.13), all confirmed:
- `senderMode: 'trusted'` works: `evm_sendRawTransactionSyncAs [raw, from]` returns a receipt with status 0x1.
- `miningConfig: {type: 'manual'}` queues transactions (receipt null) until `node.mine()`. 3 queued transfers landed in one block.
- `blockGasLimit: 300_000_000n` mined 1000 transfers in a single block, all status 0x1.
- revm loads in Bun. The option is `engine: await createRevmEngine({wasm})` (an object on `createNode`), not `createEngine` (that is only for `webevm/worker-host` `exposeNode`). `wasm` = bytes of `require.resolve('revm-wasm/revm.wasm')`; `node.engine.id` is `revm-wasm`.
- Throughput, 2000 single-sender transfers, default engine: recover+auto about 1700 tx/s; trusted+manual(500) about 16900 tx/s (about 10x).

Plan 1 results (n=10000, webevm@0.9.1 default engine, approaches 01 and 02): median 273-4,238 TPS. `mine()` dominates 02, and eth-transfer is about 315 TPS with about 31 s per run spent in `mine()` for 10,000 fresh recipients; block size 500 vs 2000 gave the same TPS, consistent with a per-new-account cost. This points at the engine, not the pipeline, but only revm (approach 05, plan 2) can confirm it. Stays proposed.

---
title: State root per block, deferred, or none
status: proposed
date: 2026-11-19
tags: architecture, engine
---

## Goal
Know what a verifiable state root costs in throughput.

## People
- Claude — author
- Aaron — decider

## Solution: none — No state root (approach 02)

## Solution: per-block — Merkle state root every block (approach 03)

## Solution: deferred — State root every K blocks (approach 03, option)

## Decision
Open. Measured by approaches 02 vs 03.

Notes: Plan 1 only has the `none` side (01 and 02, both stateRoot none; 273-4,238 TPS). The per-block and deferred costs come from approach 03 in plan 2. Stays proposed.

---
title: Chain persistence in the playground
status: accepted
date: 2026-11-19
tags: architecture, web
decision: native
---

## Goal
Playground chains keep blocks, receipts and balances across page reloads.

## People
- Claude — author
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| history | Explorer history survives reload | 5 | Higher = blocks and receipts come back. |
| effort | Little glue code | 4 | Higher = less code to write and maintain. |

## Solution: native — webevm persistence adapter (createIndexedDBPersistence)
| criterion | score |
| --- | --- |
| history | 5 |
| effort | 5 |

## Solution: own — dumpState/loadState plus our own block and receipt store
| criterion | score |
| --- | --- |
| history | 5 |
| effort | 2 |

## Decision
Use webevm's own `persistence` option (IndexedDB adapter in the browser). Spike `evm-benchmarks/spike/playground.test.ts` (webevm 0.9.1, Bun 1.3.13), 3/3 pass with an in-memory adapter:
- `PersistenceAdapter` is `{load(): Promise<SerializedState | null>; save(state): Promise<void>}`: one record for the whole chain. `createNode` calls `load()` at creation and applies it only if `saved.chainId` matches; `save()` is awaited inside each state-changing request.
- After 3 mined transfers and `dispose()`, a second node on the same adapter reports `eth_blockNumber` 0x3, `eth_getBlockByNumber(2, true)` lists the tx, the receipt has status 0x1 and balances match. Blocks and receipts survive, so the fallback is not needed.
- `initialBalances` do not override restored state: the restored balance wins on reopen.
- revm via `createNode({engine: await createRevmEngine({wasm})})` runs a transfer; `node.engine.id` is `revm-wasm`.
- Consequence: the whole state is re-serialised on every save, so cost grows with chain size (risk R10). `save()` must not call back into the node. Playground chain ids must stay 31337 for a persisted chain to load.

---
title: Web bundler
status: accepted
date: 2026-11-19
tags: architecture, web
decision: vite
---

## Goal
Bundle the browser playground so module Workers, the revm `.wasm` and static solc/OpenZeppelin files work from any static path.

## People
- Claude — author
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| assets | Worker and wasm emitted correctly | 5 | Higher = `new Worker(new URL(..))` and `.wasm` work without hand wiring. |
| effort | Little glue code | 3 | Higher = fewer moving parts. |

## Solution: bun — Bun HTML bundler (Bun.build on index.html)
| criterion | score |
| --- | --- |
| assets | 1 |
| effort | 4 |

## Solution: vite — Vite
| criterion | score |
| --- | --- |
| assets | 5 |
| effort | 4 |

## Decision
Use Vite. Bun 1.3.13 was tried first with a throwaway worker and revm-wasm: the worker chunk was not emitted (the bundle kept `new URL("./probe.worker.ts", import.meta.url)`, a `.ts` file that is not in dist) and `revm-wasm/wasm-url` stayed `new URL("../wasm/revm.wasm", import.meta.url)` with no such file emitted. Vite 7 emitted `assets/probe.worker-*.js`, rewrote the URL to it relative to `import.meta.url`, and emitted `assets/revm-*.wasm` for both import forms. `base: './'` gives relative URLs. soljson and the OpenZeppelin `.sol` tree are copied by `packages/web/build.ts` into `public/` (so dev and dist both serve them). Tailwind 4 via `@tailwindcss/vite`.

---
title: Playground theming via CSS-variable tokens
status: accepted
date: 2026-11-19
tags: architecture, web
decision: tokens
---

## Goal
Give the playground three themes (Dark, Light, Paper) without hard-coding colours in components.

## People
- Claude — author
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| onesys | One styling system | 5 | Higher = one place to change a colour. |
| deps | No new dependency | 4 | Higher = nothing new to install or maintain. |
| fidelity | Matches the designer's palette | 3 | Higher = closer to the mockups. |

## Solution: tokens — Semantic CSS variables per theme, mapped into Tailwind 4 (`@theme inline`)
| criterion | score |
| --- | --- |
| onesys | 5 |
| deps | 5 |
| fidelity | 4 |

## Solution: sheet — Port the mockups' inline styles to a separate stylesheet
| criterion | score |
| --- | --- |
| onesys | 1 |
| deps | 5 |
| fidelity | 5 |

## Solution: lib — Themed component library (daisyUI, shadcn/Radix)
| criterion | score |
| --- | --- |
| onesys | 4 |
| deps | 1 |
| fidelity | 2 |

## Decision
Tokens. Colours live only in `packages/web/src/theme/tokens.css`, one `:root[data-theme=…]` block per theme; Tailwind utilities (`bg-surface`, `text-muted`, …) read them through `@theme inline`. A pre-paint script in `index.html` sets `data-theme` from `localStorage['evmb.theme']` or `prefers-color-scheme`. Two tests guard it: WCAG contrast for every token pair in every theme, and a grep that fails on raw colours outside the tokens file.

---
title: Explorer views on a linear chain; fork views deferred to real fork data
status: accepted
date: 2026-11-19
tags: architecture, web
decision: linear
---

## Goal
Add richer block-explorer views to the Chains page without showing data the chains do not have.

## People
- Claude — author
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| honest | Shows only real data | 5 | Higher = nothing invented. |
| value | Useful today | 3 | Higher = more insight into current chains. |
| effort | Low effort | 2 | Higher = less to build and maintain. |

## Solution: linear — Build only the four views that work on a linear chain (Table, Chain, Timeline, Fisheye)
| criterion | score |
| --- | --- |
| honest | 5 |
| value | 4 |
| effort | 3 |

## Solution: all — Build all six mockup views, with invented fork data
| criterion | score |
| --- | --- |
| honest | 1 |
| value | 3 |
| effort | 1 |

## Solution: none — Skip the new views
| criterion | score |
| --- | --- |
| honest | 5 |
| value | 1 |
| effort | 5 |

## Decision
Linear. Playground and benchmark chains are linear: one block per height, no forks, no finality. The two fork views in the mockups need fork data these chains do not produce, and would have needed invented fork rules and placeholder values. Fork views come back with snapshots, export/import and restore (explorer spec steps 2-3), when real fork data exists.

---
title: Cap on running chains in one tab (warn 4, refuse 8, no auto-close)
status: accepted
date: 2026-11-19
tags: architecture, web
decision: warn-refuse
---

## Goal
Keep the playground responsive when many chains are open at once: each running chain holds an engine (and, for sequencer chains, verify workers).

## People
- Claude — author
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| safe | Tab stays responsive | 4 | Higher = memory and CPU stay bounded. |
| control | User keeps control | 4 | Higher = nothing is closed or lost behind the user's back. |
| effort | Low effort | 2 | Higher = less to build and maintain. |

## Solution: none — No cap
| criterion | score |
| --- | --- |
| safe | 1 |
| control | 5 |
| effort | 5 |

## Solution: lru — Auto-close the least recently used chain
| criterion | score |
| --- | --- |
| safe | 5 |
| control | 1 |
| effort | 2 |

## Solution: warn-refuse — Warn at 4 running chains, refuse to open more at 8, never auto-close
| criterion | score |
| --- | --- |
| safe | 4 |
| control | 5 |
| effort | 4 |

## Decision
Warn and refuse. A notice appears at 4 running chains (`LIVE_WARN`); opening or adding a ninth is refused with an error that tells the user to delete one or reload (`LIVE_MAX` = 8). Nothing is closed automatically, so a chain the user is looking at never disappears. The chain list only peeks at running chains and never opens one.

---
title: Chain snapshots via webevm dumpState/loadState
status: accepted
date: 2026-11-19
tags: architecture, web
decision: dump-load
---

## Goal
Build chain snapshots, in-place restore and file import/export on webevm's `dumpState`/`loadState`, if they are faithful enough.

## People
- Aaron — decider

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| exact | Exact state | 5 | Higher = blocks, hashes and receipts come back identical. |
| effort | Low effort | 3 | Higher = less to build and maintain. |
| local | Works for every chain | 3 | Higher = also works for ephemeral (benchmark) chains. |

## Solution: dump-load — Use webevm dumpState / loadState
| criterion | score |
| --- | --- |
| exact | 5 |
| effort | 5 |
| local | 5 |

## Solution: replay — Replay recorded transactions
| criterion | score |
| --- | --- |
| exact | 3 |
| effort | 2 |
| local | 2 |

## Solution: idb-copy — Copy the IndexedDB database
| criterion | score |
| --- | --- |
| exact | 5 |
| effort | 3 |
| local | 1 |

## Decision
Use `dumpState`/`loadState`. Spike: `evm-benchmarks/spike/snapshots.test.ts`, 18 tests, all passing, on webevm 0.9.1 with {auto, manual mining} × {default engine, revm}; ~5 transfers per case. Verdicts:

- **Hash stability: YES.** After `dumpState` then `loadState` into a fresh node, every block's `hash`, `parentHash`, `timestamp` and tx hashes, every receipt, `eth_blockNumber`, balances and the sender nonce are identical (`toEqual`). This held even when the fresh node was created more than a second later, because a loaded dump brings its own block 0. So a fork opened from a snapshot shares real block hashes with the original up to the snapshot height, and explorer step 3 can match shared history by hash (block hash, not tx content — see Consequences).
- **JSON round trip: YES.** The dump survives `JSON.stringify` with a `$bigint` replacer and `JSON.parse` with the matching reviver, deep-equal to the original, and still loads. In 0.9.1 the dump contains no bigint at all (only strings, numbers, arrays, objects; keys `version, chainId, accounts, code, storage, blocks, receipts, transactions`), so the `$bigint` encoding is a safeguard for the file format, not something this version needs. The chain file's own fields (e.g. balances above 2^53 held in our records) still use it.
- **Cross-engine loading: YES, both ways.** A dump from the default engine loads into revm and the reverse; blocks, hashes, receipts and balances are identical and the node keeps executing new txs on the new engine. Import therefore accepts any `engine` value; the file still records it for information. No engine-mismatch rejection is needed, and no `test.todo` was left.
- **Restore into a running node: NO, it merges; restore reloads into a fresh node instead.** Dump after 3 txs (height 3 in auto mining, height 1 in manual mining), mine 2 more, `loadState(dump)` on the same node: `eth_blockNumber` is back to the dump height, the later blocks and their receipts are null, the observed state (blocks, receipts, the two spike accounts' balances and the sender nonce) equals the height-3 state, and the node accepts new txs afterwards. But `loadState` only puts the dump's accounts, code and storage and never clears newer ones: an address funded and a contract deployed after the dump keep their balance and code (spike test "loadState merges into a running node", found in the final review). So an approach's `restore()` disposes the node and loads the dump into a fresh one, the same path as `setup({dump})`. Approach tests check that after a restore an address funded after the snapshot has balance 0 and a contract deployed after it has no code (`eth_getCode` is `0x`) and no storage.
- **2,000-block chain (1 transfer per block, auto mining): size about 5,665 KB (5.5 MB, about 2.8 KB per block), identical on both engines.** Times (ms): dump 1-3, JSON encode 10-36, decode 15-21, `loadState` into a fresh node 81-85; building the chain took about 450. The JSON round trip is deep-equal to the original dump; after `loadState` only the height is checked. The 20 MB warning corresponds to roughly 7,000 such blocks. Heavier blocks (contract deploys, logs) will be larger; not measured here.

Limits of the spike: apart from the merge regression (one transfer and one tiny contract deploy), only ETH transfers were exercised (no logs, and contract storage only in that regression), and the sequencer's in-flight queue is outside webevm and so not covered; restore on a sequencer chain is refused while txs are pending (see the design spec).

## Consequences
- **Block hashes do not cover tx content** (found in Task 4): webevm's `transactionsRoot` is a zero placeholder, so two forks can share a block hash at a height while holding different txs. Explorer step 3 must detect divergence by per-block tx hashes plus height, not by block hash alone. Shared history still lines up by hash.
- Restore loads into a fresh node, so webevm `loadState` keeping the manual-mining queue no longer matters (risk R14, closed). Restore on a sequencer chain still requires `pending() === 0`, because the sequencer's in-flight txs live outside webevm.

---
title: "Assets: identity + metadata registry, live reads, no cache"
status: accepted
date: 2026-11-19
tags: architecture, web
decision: registry
---

## Goal
Give the playground a first-class notion of an asset (native ETH and ERC-20s) that survives snapshots, forks and file export/import, without it ever disagreeing with the chain.

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| truth | Never stale | 5 | Higher = shown values always match the chain. |
| effort | Low effort | 4 | Higher = less to build and maintain. |
| travel | Travels with chains | 3 | Higher = survives fork, snapshot and export/import. |

## Solution: registry — A: identity + metadata registry, live reads, no cache
| criterion | score |
| --- | --- |
| truth | 5 |
| effort | 4 |
| travel | 4 |

## Solution: indexer — B: indexer that caches balances, supply and allowances
| criterion | score |
| --- | --- |
| truth | 3 |
| effort | 1 |
| travel | 2 |

## Solution: derive — C: no registry, derive tokens from contract records
| criterion | score |
| --- | --- |
| truth | 5 |
| effort | 5 |
| travel | 3 |

## Decision
A. Store only identity and metadata (symbol, name, decimals, origin, issuer, mintable); read supply, balances and allowances from the chain every time. B was rejected as too much machinery for playground scale and because a cache can go stale. C cannot represent imported tokens, origin or issuer. Details:

- **Identity.** `AssetId` is `<chainId>:native` or `<chainId>:<lowercase address>`, where `chainId` is the playground `ChainInfo.id` (a UUID), not the EVM chain id 31337, which every chain shares. Fork and import call `rebase` so the new chain's assets carry the new id in both `id` and `chainId`; the parent's list is unchanged. Native is never stored.
- **Allowance discovery.** Approval logs from block 0 give the (owner, spender) pairs; each pair is re-read with `allowance()`, because OpenZeppelin 5 `transferFrom` emits no `Approval` when it spends, so the last log would show a stale amount. Zero allowances are dropped.
- **Amounts.** A custom `parseAmount` replaces viem `parseUnits`: `parseUnits` rounds extra decimals instead of refusing them and accepts negatives. `parseAmount` refuses extra fractional digits, negatives and non-numbers inline before signing.
- **Imported tokens** also get a contract record, with `txHash` zeroHash and deployer `owner()` or zeroAddress (ruling R1: the real deploy tx is unknown), written only if no record exists for that address, so a real deployment record is never overwritten.
- **Decimals** 0 to 255 are accepted (uint8).

## Consequences
- Every Assets view costs chain reads; allowance discovery scans all logs from block 0 (risk R16).
- Upgrade path to B (an incremental indexer keyed by block) stays open: the registry's stored shape does not change.

---
id: ADR-0016
title: "Swap: one contract per chain, offer book read from contract storage"
status: accepted
date: 2026-11-20
tags: architecture, swap, step-2
decision: storage
---

## Goal
Read the same-chain swap's offer book (roadmap step 2, board t-61) so the Swap page never shows an offer as open when the chain says it isn't, with as little machinery as possible.

## Hypothesis
- We believe: keeping offers in a `Swap.sol` mapping with a public getter and `nextId`, read directly by `@evmb/swap`, is enough for the playground
- Will result in: a book that is always correct, needs no stored state, and travels with snapshots, forks and imports for free
- Measured by: the Swap page loads its book in well under a second with a few hundred offers on a chain; no stale-offer bug reports

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| truth | Never stale | 5 | Higher = the book always matches the chain. |
| effort | Low effort | 4 | Higher = less to build and maintain. |
| travel | Travels with chains | 3 | Higher = no extra state to carry through snapshot, fork and export/import. |
| scale | Scales with history | 2 | Higher = read cost does not grow with every offer ever made. |

## Solution: storage — A: offers in a mapping, read with offers(1..nextId-1)
Events are used only for Activity and execution reports.

| criterion | score |
| --- | --- |
| truth | 5 |
| effort | 5 |
| travel | 5 |
| scale | 2 |

Pros:
- Can't go stale; nothing to cache or invalidate
- No new stored state; snapshots, forks and imports just work
- The contract is the single source of truth, which step 5 (on-chain order book) builds on

Cons:
- Reads every offer ever made, open or not (one call per offer)

## Solution: logs — B: rebuild the book from OfferMade/Taken/Cancelled logs
| criterion | score |
| --- | --- |
| truth | 4 |
| effort | 3 |
| travel | 5 |
| scale | 1 |

Pros:
- No getter needed in the contract

Cons:
- Another from-block-0 log scan (the same cost as R16)
- State must be reconstructed from events; easy to get subtly wrong

## Solution: index — C: index offers in the app's key-value store
| criterion | score |
| --- | --- |
| truth | 2 |
| effort | 2 |
| travel | 1 |
| scale | 5 |

Pros:
- Fastest reads; cost independent of history

Cons:
- Goes stale on restore, fork and import unless every path rebuilds it
- New state to validate in imported files

## Decision
A. Also decided with Aaron: one `Swap` per chain, deployed explicitly (Studio's "Deploy Swap.sol", or the Swap page's "Deploy Swap.sol?" button) and found from contract records (name `Swap`, matching ABI, newest wins). Reports take the Swap address from the transaction's `to`.

Calls made after the builder check (spec `docs/superpowers/specs/2026-11-20-swap-design.md`):
- **Revert reasons.** "Already taken/cancelled" is worked out from logs ordered by block and tx index, so a same-block race names the winner. Other failures are replayed with `eth_call` at the parent block; an approve or transfer earlier in the same block is not seen (backlog t-68).
- **Activity** finds reverted takes by scanning blocks for txs to the Swap with status 0 (backlog t-69).
- **Price.** Quote amount = amount × price, rounded half-up to the quote token's decimals; the book shows the price from stored amounts (4 dp), compared exactly with BigInt, ties lowest id first.
- **Crossing offers** get the mockup's advisory note only; Swap does not match.
- **ERC-20s only**; native ETH can't be escrowed with `transferFrom` (backlog t-70).
- **No named markets**: a market is any (base, quote) pair of the chain's assets (backlog t-71).
- **Rich data at its point of origin.** `take` stores the `taker` and `closedBlock` in the offer, and `cancel` stores `closedBlock` too, so "who took it, and when it closed" is O(1) via `offers(id)` with no event join. A report's winner (taker and block) and "your offers" ("taken by …") read them from the offer, and the report's status-log query is narrowed to `closedBlock`; an open offer needs no log query. Activity reads `OfferTaken`/`OfferCancelled` logs: it is an event feed by design.
- **History window.** Playground chains keep webevm `stateHistory: {blocks: 256}` (benchmark chains keep none), so a failure report replays at the parent block while it is within 256 blocks; older than that falls back to `latest` and the report says so.
- **A take stays on the page.** The mockup wins over the spec's "navigates to": after a take the page shows a success or danger flash with a "View report →" link.

## Consequences
- Book reads grow with every offer ever made (risk R17); upgrade path is an indexer keyed by block (backlog t-67) without changing the contract.
- Known O(n) spots, each a logged risk with a backlog card: Activity's block scan (R19, t-69), "your offers" filtering all offers (R20, t-72), replay blind spots and the 256-block window (R18, t-68). Fee-on-transfer and rebasing tokens leave escrow short (R22, t-74; ERC-20-only scope).
- A report's status lookup is one block's logs since `cancel` also stores `closedBlock` (R21 closed, t-73).
- Reports and Activity are derived from the chain, so they work after reload, fork and import.

---
id: ADR-0017
title: "Walkthroughs: one file, two runners; pages exchange values with the running walkthrough"
status: accepted
date: 2026-11-20
tags: architecture, web, walkthrough
decision: declare
---

## Goal
Give newcomers a clear, jargon-free path through the playground, and let anyone load, replay and step through the scenarios our tests run, on the real pages, editing values as they go.

## Hypothesis
- We believe: a walkthrough as a JSON file (keys with initial values, plus steps and checks) run by both `bun test` and an in-app wizard ribbon that fills and presses the real pages
- Will result in: walkthroughs that can't drift from the tests, and a guided UI that teaches the actual app
- Measured by: every bundled walkthrough passes headless and completes in the browser by pressing Next only; an edited run records the values actually used

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| robust | Robust to UI change | 5 | Higher = page markup changes don't break walkthroughs. |
| shared | Shared with tests | 5 | Higher = the headless and UI runs share code and outputs. |
| reach | Reaches all page state | 4 | Higher = dialogs and component state can be filled and read back. |
| effort | Low effort | 3 | Higher = less to build and less per page. |

## Solution: declare — 1: pages declare fields, actions and outputs
`useWizardField` (in, and read back), `useWizardAction` (what Next presses), `useWizardReport` (outputs after an action, whoever pressed), `data-wizard` markers for pulse and focus mode.

| criterion | score |
| --- | --- |
| robust | 5 |
| shared | 5 |
| reach | 5 |
| effort | 3 |

Pros:
- Typed and explicit; works for dialogs and internal state
- Pages report the same `Outputs` the headless runner returns, so both runs record identically
- The same markers drive pulse and focus mode

Cons:
- A few lines per page per step type

## Solution: url — 2: URL pre-fill
| criterion | score |
| --- | --- |
| robust | 4 |
| shared | 2 |
| reach | 2 |
| effort | 4 |

Pros:
- Least machinery; deep links to pre-filled screens

Cons:
- Dialog open state must go in the URL; values are strings; no way back for outputs

## Solution: robot — 3: drive the DOM with selectors
| criterion | score |
| --- | --- |
| robust | 1 |
| shared | 1 |
| reach | 3 |
| effort | 4 |

Pros:
- No page changes

Cons:
- Breaks with markup changes; React controlled-input hacks; shares nothing with the headless runner

## Decision
1. Also decided with Aaron: one file, two runners (the test is the walkthrough); the ribbon drives the real pages with a focus mode for newcomers, not separate simplified pages; a walkthrough's named things are **keys** with initial values the user may change, and their **actual values** (addresses, ids, tx hashes) are captured when each step completes.

Claude's calls (spec `docs/superpowers/specs/2026-11-20-walkthroughs-design.md`): the name "walkthrough" ("scenario" is taken by benchmarks); the runner lives in `packages/web/src/walkthrough/` because steps act on the web app's stores; one fresh chain per run; `approve` is its own step; `from` switches the acting account; checks broken by a user edit show amber; Back doesn't undo; only the step types the two bundled walkthroughs use.

## Consequences
- Each page that takes part grows a few wizard lines, and handlers that keep outcomes internal (e.g. the take receipt) report them.
- Pages report errors to the ribbon by throwing from their registered action; the ribbon shows the message.
- Next waits for a chain or account switch to land before pressing the page's action (R23).
- Focus mode dims the sidebar as well as the page chrome.
- Render-time writes in `useWizardField` / `useWizardAction` and the missing DOM harness are logged risks (R24, R25, backlog t-79, t-80).
- Deferred, each a backlog card: `transfer`, `cancel`, snapshot / fork / restore steps (t-77); reusing an existing chain and funding traders on it (t-78).

---
id: ADR-0018
title: "Order book: two venues (on-chain, off-chain with on-chain settlement) behind one Venue API"
status: accepted
date: 2026-11-20
tags: architecture, orderbook, step-5
decision: both
---

## Goal
A Trade screen with limit and market orders and a live book, on a UI-free package with a realistic API over a lower-level persistence API that IndexedDB can back, so the playground can compare order-book designs.

## Hypothesis
- We believe: one `Venue` API with two implementations (orders resting in `OrderBook.sol`; signed orders in a store matched off-chain and settled by `Settlement.sol`) and a venue switch on the Trade screen
- Will result in: two real designs exercised by the same screen, walkthroughs and benchmark
- Measured by: both walkthroughs pass headless and in the ribbon; `book-match-onchain` vs `book-match-offchain` give comparable numbers

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| compare | Compares designs | 5 | Higher = both designs can be run and measured the same way. |
| real | Realistic | 4 | Higher = the API and storage look like a real venue's. |
| effort | Low effort | 3 | Higher = less to build. |
| truth | Never shows unhonourable liquidity | 5 | Higher = the book only shows what a settle would honour. |

## Solution: both — two venues, one API, header switch
| criterion | score |
| --- | --- |
| compare | 5 |
| real | 5 |
| effort | 2 |
| truth | 4 |

Pros:
- Same screen, walkthroughs and benchmark for both designs
- Uses the persistence API for real (off-chain book, attempt journal)

Cons:
- Two contracts and two venue implementations to build

## Solution: onchain — orders rest in OrderBook.sol only (t-64 as written)
| criterion | score |
| --- | --- |
| compare | 1 |
| real | 3 |
| effort | 4 |
| truth | 5 |

Pros:
- Simplest; the contract is the only truth

Cons:
- Every place/cancel costs gas; no use for the persistence API

## Solution: offchain — signed orders and off-chain matching only (t-65)
| criterion | score |
| --- | --- |
| compare | 1 |
| real | 5 |
| effort | 3 |
| truth | 4 |

Pros:
- Free to place; how real venues work

Cons:
- No on-chain baseline to compare against

## Decision
Both. Decided with Aaron: a realistic API over a lower-level persistence API; a venue switch in the header (not side by side); a walkthrough per venue; t-64 moved ahead of t-62 and t-63, including t-65's single-chain work.

Claude's calls (spec `docs/superpowers/specs/2026-11-20-orderbook-design.md`, "Settled after the builder check"): failed attempts journalled by the sender in the Store for both venues (no block scan); the benchmark uses the package's lower layers and times only transactions; off-chain liquidity capped per maker, summed, oldest first; market orders carry a worst price with a 1% default slippage bound; no settlement choices and no fees in this step.

## Consequences
- The off-chain book's fill/cancel truth is on-chain; the store holds signed orders and attempts only.
- Off-chain liquidity reads each maker's balance and allowance live (O(makers) per book read; risk to log).
- The comparison deliberately excludes off-chain matching time; reports must say so.
- Store keys use `scope` (the app's chain id), not the EVM chain id: every playground chain is 31337 and a fresh chain deploys at the same addresses, so chain-id keys collided. A fork starts with an empty book and journal.
- `Venue.committed(owner, asset)` was added: the off-chain form's allowance need must include the maker's other open orders, or Approve more unfunds older ones (on-chain it is 0, the escrow holds it).
- A limit order whose matching is cut short by `maxLevels` would rest crossing the book, so the contract reverts instead (tested for the buy side); the package pre-checks and tells the user before sending.
- The taker pays each maker per fill (ceil per fill) and escrows only its resting part: escrow-then-refund at one ceil can't cover the sum of per-fill ceils. Allowances need `quoteFor(up)` plus one raw unit per fill.
- Attempts carry the decoded revert `reason`; failed orders show it as a badge. Expired orders show as cancelled.
- O(n) reads and contract list growth are logged risks with backlog cards (R26-R33, t-82 to t-85).

---
id: ADR-0019
title: "Liquidity pool: one Pool.sol per pair that is its own LP token (v2 shape, from scratch)"
status: accepted
date: 2026-11-21
tags: architecture, pool, step-4
decision: pair
---

## Goal
A GBP/USD pool to add/remove liquidity and swap against with a quote and a slippage limit, giving later steps a reference price, readable in a playground.

## Hypothesis
- We believe: one small x·y = k contract per pair, itself the ERC-20 LP token, with a UI-free `@evmb/pool` that mirrors its maths to the unit
- Will result in: quotes that always match execution, and a pool price the order book and Swap can reference
- Measured by: quote == on-chain output in tests across decimals; `amm-swap` verifies conservation and k

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| read | Readable | 5 | Higher = easy to read and explain in a playground. |
| familiar | Familiar | 4 | Higher = matches what people know (Uniswap v2). |
| effort | Low effort | 3 | Higher = less to build. |
| lp | LP transferable | 2 | Higher = LP shares are a normal ERC-20. |

## Solution: pair — one Pool.sol per pair, its own LP ERC-20
| criterion | score |
| --- | --- |
| read | 5 |
| familiar | 5 |
| effort | 4 |
| lp | 5 |

Pros:
- About a page of Solidity; the v2 model people know
- LP shares are transferable ERC-20s

Cons:
- One deploy per pair; no factory

## Solution: singleton — one contract for every pair, internal LP balances
| criterion | score |
| --- | --- |
| read | 3 |
| familiar | 2 |
| effort | 3 |
| lp | 1 |

Pros:
- One deploy

Cons:
- LP not transferable; less familiar

## Solution: vendor — vendor Uniswap v2
| criterion | score |
| --- | --- |
| read | 1 |
| familiar | 5 |
| effort | 4 |
| lp | 5 |

Pros:
- Battle-tested

Cons:
- Hard to read in a playground; licence questions

## Decision
pair. Decided with Aaron: the pool goes next (before t-62); the screenshot (design/step4/Pool.png) is the layout reference.

Claude's calls (spec "Settled after the builder check"): LP shares normalised to 18-decimal whole units before the √ (first deposit locks 1,000 raw units); `amm-swap` verifies order-independent invariants (conservation, positive outputs, final k ≥ start) with minOut = 0; a pool belongs to an unordered pair (public base/quote, found in either order, no duplicates).

## Consequences
- Prices display from an exact rational of the reserves (4 dp half-up); orderbook-style integer units collapse when the oriented quote token has few decimals (USD per GBP at 2 dp).
- The unordered-pair lookup reads `base()`/`quote()` on every record; it skips only no-code and decode failures, so transport errors surface instead of letting the page offer a duplicate deploy.
- The walkthrough needed a `transfer` step: a launched token's supply goes to its issuer, so Bob could not get GBP otherwise (closes part of t-77).
- `amm-swap` gives each trader one direction so verify checks the paid token exactly; price impact is Uniswap's (fee excluded), not the pool-price move.
- Dust-reserve price skew (R38, t-88), a uint256 overflow ceiling (R39, t-89) and fee-on-transfer tokens (R40, t-89) are logged risks.

---
id: ADR-0020
title: "Workspace files: one file holds the whole playground; a permanent top bar carries File and profile menus"
status: accepted
date: 2026-11-21
tags: architecture, web, workspace
decision: whole
---

## Goal
Reset, save and open the whole playground from a File menu, and switch accounts from a profile menu, so a workspace can be started fresh, kept, and shared.

## Hypothesis
- We believe: one `evm.fun/workspace` file (accounts with keys, chains as today's chain files with their ids, snapshots, records, walkthrough data, order-book rows, selection) opened all-or-nothing
- Will result in: New/Open/Save that behave like any desktop app's
- Measured by: Save → New → Open round-trips every page's data exactly, including links and walkthrough runs, with more than 8 chains

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| complete | Complete | 5 | Higher = Open restores everything the user had. |
| simple | Simple to use | 4 | Higher = one file, one action. |
| safe | Safe | 4 | Higher = nothing is lost when an Open fails. |
| small | Small files | 2 | Higher = smaller files. |

## Solution: whole — one workspace file
| criterion | score |
| --- | --- |
| complete | 5 |
| simple | 5 |
| safe | 4 |
| small | 2 |

Pros:
- File semantics people expect; shareable

Cons:
- Contains private keys; large with snapshots

## Solution: chain — the current chain only (today's export)
| criterion | score |
| --- | --- |
| complete | 2 |
| simple | 4 |
| safe | 4 |
| small | 4 |

Pros:
- Exists already

Cons:
- New can't reset accounts or walkthroughs

## Solution: parts — one file per area
| criterion | score |
| --- | --- |
| complete | 4 |
| simple | 1 |
| safe | 4 |
| small | 3 |

Pros:
- Flexible

Cons:
- Open becomes a multi-step chore

## Decision
whole. Decided with Aaron: a workspace file holds everything; New clears (offering Save first), Open replaces (same offer), Save warns about keys; one permanent top bar with File (incl. Import/Export chain) and a profile menu; the sidebar becomes navigation only.

Claude's calls (spec "Settled after the builder check"): Open is all-or-nothing (in-memory backup restored on failure); chains handled one at a time (works beyond the 8 live chains); per-browser settings aren't workspace data; `@evmb/orderbook` Store gains `entries(table)`; chain ids kept on Open.

## Consequences
- Saved files contain private keys (playground keys only; warned on first Save).
- Files grow with snapshots and chain history.
- Save with 8 live chains opens a transient dump-only chain beyond LIVE_MAX (one at a time, closed straight after); normal opens keep the cap.
- `kv` silently falling back to memory made persistence a precondition: New and Open are refused up front when storage isn't persistent, instead of reloading into nothing.
- Restore after a failed Open is best-effort: clear, then load the in-memory backup; Open refuses if the current workspace can't be backed up.
- `@evmb/orderbook` Store gained `entries(table)` so order-book rows can be saved.
- Risks R42–R46 log the keys in the file, the missing size cap, Open replacing everything, orphaned state, and the nine-engine peak.

---
id: ADR-0021
title: "Hash-locked cross-chain swap: the maker's lock is the offer, the page plays both parties"
status: accepted
date: 2026-11-21
tags: architecture, web, htlc
decision: lock
---

## Goal
Swap GBP on one chain for USD on another with no trusted party: either both legs complete or both are refunded.

## Hypothesis
- We believe: a hash time-locked `HashLock.sol` on each chain, where the maker's lock carries the terms (`wantChain`, `wantLock`, `wantToken`, `wantAmount`), is enough to find, answer, claim and refund a swap
- Will result in: a claim path and a refund path that each produce a report, with no off-chain offer registry
- Measured by: both paths run headless and in the page; the secret is shown only to the maker until claimed

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| simple | Simple | 5 | Higher = fewer moving parts. |
| honest | Real data only | 4 | Higher = everything shown comes from chain logs. |
| safe | Safe | 4 | Higher = a mistake costs less. |

## Solution: lock — the maker's lock is the offer
| criterion | score |
| --- | --- |
| simple | 5 |
| honest | 5 |
| safe | 4 |

Pros:
- One contract per chain; the offer lives on-chain in the lock, so a reload or a saved file finds it

Cons:
- Every lock carries four extra term fields; pairing rules live in the page

## Solution: registry — a separate offer registry
| criterion | score |
| --- | --- |
| simple | 2 |
| honest | 3 |
| safe | 4 |

Pros:
- Locks stay minimal

Cons:
- A second contract and a place for offers and locks to disagree

## Decision
lock. Decided with Aaron: the maker's lock is the offer (a lock with empty `wantChain` is an answer); the page plays both parties (no watcher); unsafe timeouts warn and ask "Lock anyway" instead of blocking; the maker's secret lives in `kv` keyed by its hash until it is claimed.

Claude's calls (spec "Settled after the builder check" 3-4): `wantLock` added to the terms and no `answers` field; claim needs `block.number < timeoutBlock` and refund `block.number >= timeoutBlock`, so the two never overlap; `BadLock` refuses zero amount or recipient, a timeout not in the future, and terms with a zero `wantToken` or `wantLock`.

## Consequences
- An answer pairs with its opening lock only on matching hash, sender/recipient swapped, the wanted token, an amount at least the wanted one, and the wanted lock on the wanted chain; anything else with that hash is ignored.
- Timeouts are in blocks, so the page needs an "Advance N blocks" control; safe means the maker's remaining blocks exceed the taker's by at least 10.
- `locksFor` reads `Locked` logs from the contract's deploy block (the same unbounded read as ADR-0019's activity); logged as a risk and backlog card.
- The secret is in the workspace file while unclaimed.
- Fee-on-transfer and rebasing tokens are not supported: the recorded amount is paid out, not the amount received.
- `eth_call` simulates at the head, but a transaction mines at head + 1, so the buttons use `canClaim` / `canRefund` (blocksLeft ≥ 2 / ≤ 1) instead of simulating at the timeout edge.
- Outcomes needed more than completed/refunded: `taker lost` (A refunded, B claimed) and `maker lost` (A claimed, B refunded) cover a mixed result, beside `refunded (maker | both)` and `stuck`.
- `unsafe` in a report is a proxy: A's head when B answered is not recorded anywhere (two chains share no clock), so it is judged from each lock's own block unless the page passes `headAAtAnswer` (kept in the workspace file as `answers`).
- The core `Approach` gains an optional `mine(n)` so the page can advance blocks; the sequencer's mine refuses while transactions are pending, so Advance is disabled then.
- Older HashLocks on chain A are not searched after a redeploy (risk R50, card t-94); the secret in the browser and in files is risk R47.

---
id: ADR-0022
title: "Incremental chain storage: state rows + block rows; boot from a state-only dump"
status: accepted
date: 2026-11-23
tags: architecture, chains, cloudflare
decision: diff-rows
---

## Goal
A chain node must persist its chain so that per-block work and memory stay flat as the chain grows.

## Hypothesis
- We believe: storing only what each block changed (state rows plus one block row), and booting a fresh node from a state-only dump, keeps cost flat
- Will result in: a commit of a few rows per block and memory far under the Durable Object's 128 MB at any height
- Measured by: a 10,000-block soak (`make soak-node`): same root and next block after a fresh boot at 2,500, 5,000 and 10,000; flat commit time and writes; memory (JS heap + external) under 128 MB

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| flat | Flat cost | 5 | Higher = per-block time, writes and memory do not grow with height. |
| simple | Simple | 4 | Higher = less code and fewer dependencies on upstream changes. |
| safe | Safe | 5 | Higher = a booted node cannot differ from the node that wrote the store. |

## Solution: diff-rows — our own per-block diff into account/slot rows
| criterion | score |
| --- | --- |
| flat | 5 |
| simple | 4 |
| safe | 4 |

Pros:
- Measured in the spike: 2.5-4.5 ms and about 3 KB per 1-tx block; boot 56 ms at any height

Cons:
- We compute the diffs ourselves (a whole-state compare, O(state) per block)

## Solution: trimmed — keep writing a dump, minus old history
| criterion | score |
| --- | --- |
| flat | 2 |
| simple | 5 |
| safe | 4 |

Pros:
- Smallest change

Cons:
- Still rewrites all state every block

## Solution: upstream — patch webevm to expose per-block change sets
| criterion | score |
| --- | --- |
| flat | 5 |
| simple | 3 |
| safe | 4 |

Pros:
- Cleanest diffs

Cons:
- Blocked on webevm changes (t-130)

## Decision
diff-rows. Decided with Aaron (design: chain store, t-129): tables `meta`, `accounts`, `code`, `storage`, `blocks` behind a tiny `Sql` interface that Durable Object SQLite and `bun:sqlite` can each be adapted to (on a DO, `sql.exec(...).toArray()` and `transactionSync`); the node rebuilds from the store on boot, every 1,000 blocks and after a rejected block.

Claude's calls: a slot at zero is treated as absent (webevm keeps it as `0x`, the trie drops it) so its row is deleted; the block row and the diff are written in one transaction; a commit that throws or a rejected block rebuilds the node from the store.

## Consequences
- Soak (10,000 blocks, file-backed SQLite): commit 0.53-0.72 ms (SQL write only), 8 rows and about 9.9 KB per block, memory (JS heap + external) 70-85 MB of the DO's 128 MB, sampled just before the every-1,000 rebuild (the node's most history), all flat; boots matched the live root and next block at 2,500, 5,000 and 10,000.
- `external` only partly reflects wasm linear memory (one revm node: external +2.4 MB, rss +15.6 MB), so `memMB` is a lower bound; the real Durable Object figure is measured under workerd in t-134.
- The diff compares whole-state dumps, so it is O(state) per block; logged as risk R51 (switch to a touched-keys diff past a few MB of state).
- The in-memory node keeps only the last 256 headers plus up to 1,000 blocks; full history stays in the `blocks` table and is never pruned.
- webevm 0.9.1 internals (the per-block timestamp via `blockEnv`) are still relied on (t-130).

---
id: ADR-0023
title: "Deploy codes live on the root chain; the cloud node mines the new chain's set-up block"
status: accepted
date: 2026-11-23
tags: architecture, chains, cloudflare, access
decision: root-codes
---

## Goal
Only people the root admin has chosen may create chains on the cloud worker, with nothing secret stored and nothing deployed from CI.

## Hypothesis
- We believe: deploy codes stored as `keccak256(code)` + expiry + uses on the root chain's `ChainAccess` (the invite mechanism, grant bit `GRANT_CREATE_CHAIN`) are enough to gate chain creation
- Will result in: a friend creating a chain with one code and being refused for a wrong, expired or used-up code
- Measured by: `make e2e-node` (issue, deploy, every refusal) against the local worker

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| simple | Simple | 5 | Higher = fewer new moving parts. |
| honest | Auditable | 4 | Higher = who issued and redeemed what is on a chain. |
| safe | Safe | 5 | Higher = a leaked store or a mistake costs less. |

## Solution: root-codes — codes on the root chain
| criterion | score |
| --- | --- |
| simple | 4 |
| honest | 5 |
| safe | 4 |

Pros:
- Reuses invites (t-133); issuing is a signed tx from evm.fun; redeems are recorded on chain; only hashes are stored

Cons:
- A short typed code is guessable (rate limit and generated 4-word codes); a code is spent even if creation then fails

## Solution: kv — a worker-side KV of codes
| criterion | score |
| --- | --- |
| simple | 5 |
| honest | 2 |
| safe | 3 |

Pros:
- No contract call to issue a code

Cons:
- A second store with its own admin API; no on-chain record of who deployed what

## Decision
root-codes. Decided with Aaron (t-134): the first chain is the root chain, created by the key named in the worker's config (`ROOT_ADMIN`, an address, not a secret); a code alone is enough (no per-use approval); the TTL bounds the risk.

Claude's calls (spec "Deviations"): the browser signs the two set-up txs and uploads them with its dump, and the new chain's Durable Object mines them as block head+1 with real state roots (evm.fun's chains compute no roots); evm.fun then replaces its local chain with the returned dump and checks the head hash, so both copies are identical. View routes (`access-controls/latest`, aliases) are not ported (t-138, t-139).

## Consequences
- Interface changes: `deployChain` takes a required `registry` option (`replaceState`, `setDeployed`) so it stays testable without the wasm loader; its errors carry `step` and `chainId`; `NodeClient.baseUrl` is `readonly`; Deploy is refused once a chain is deployed.
- Failed redeems are limited to 10 per IP per 10 minutes (`429`); request signatures are single-use within 300 s.
- A code is spent when the redeem succeeds; if the new chain's creation then fails, the admin issues another (risk R53).
- The root admin key is on Aaron's machine (`.env.live`, git-ignored) and in evm.fun's Accounts (risk R54); the worker holds only its address.
- Live target: `make deploy` to `cloud.mychain.dev`; nothing deploys from CI. The Pages build gets the URL from repo variable `NODE_URL`.
- Guessable codes and the per-IP limit: risk R52.


---
id: ADR-0024
title: "Every device is a follower until B; followers are saved as pointers in workspace files"
status: accepted
date: 2026-11-23
tags: architecture, chains, web, access
decision: all-follow
---

## Goal
Show a deployed chain on every device of its owner, with real positions and no drifting copies, before any device can write to it through the cloud node.

## Hypothesis
- We believe: making the owner's browser copy a read-only follower of the cloud chain, like any other device, is enough for "follow and show" (plan 17 part 2)
- Will result in: Deploy, join, invite, remove and the Devices panel working against one chain with no reconciliation
- Measured by: `make e2e-node` and the browser checklist in the evm.fun README section

## People
- Aaron — decider
- Claude — author

## Criteria
| id | criterion | weight | description |
| --- | --- | --- | --- |
| nodrift | No drift | 5 | Higher = every copy is the cloud chain's own blocks. |
| simple | Simple | 4 | Higher = less to change now. |
| later | Ready for B | 3 | Higher = B (follow and use) needs less rework. |

## Solution: all-follow — every device is a follower, including the owner's
| criterion | score |
| --- | --- |
| nodrift | 5 |
| simple | 3 |
| later | 4 |

Pros:
- One kind of copy; positions are real everywhere
- Device management is just txs sent to the cloud chain

Cons:
- The owner's copy goes read-only after Deploy ("Read-only until B: this chain lives on the cloud")

## Solution: owner-writable — the owner's copy stays writable
| criterion | score |
| --- | --- |
| nodrift | 1 |
| simple | 4 |
| later | 2 |

Pros:
- Less change now

Cons:
- The owner's copy and the cloud chain drift apart, and B must reconcile them

## Decision
all-follow. Decided with Aaron (design option (ii) rejected): Deploy converts the owner's copy to a follower (a chain deployed earlier converts when opened: quietly if its head matches the cloud block hash, else the user picks Export or Convert anyway).

Claude's call: a follower is saved in workspace files as a pointer (node URL, chain id, the account that follows) together with its contract and asset records, not as a copy of the chain; opening it makes no request, and the follower boots from the cloud's `state` on demand.

## Consequences
- No playground page writes to a deployed chain until B; they show a read-only message. (B is now done: ADR-0025, plan 21.)
- A workspace file stays small, and a follower's state is never trusted from the file: it is re-fetched and root-checked.
- A removed or mismatched follower stops and says so; the user deletes it or joins again.
- Polling cost and the multi-use writer code: risks R55 and R57.


---
id: ADR-0025
title: "The cloud orders writes; the chain checks who submits, contracts check who acts"
status: accepted
date: 2026-11-24
tags: architecture, chains, access, devices
decision: cloud-orders
---

## Goal
Let a device on a deployed chain write: a tx runs on its own copy at once, and the chain still ends with one order that every copy agrees on.

## Hypothesis
Devices that write offline will sometimes send txs that clash (one balance spent twice). Someone has to pick which one wins, and the rest must say so rather than vanish.

## People
- The owner and members who use a chain from a phone or laptop, sometimes offline
- The chain admin, who decides who may submit
- Contract authors, who decide who may do what inside a contract

## Criteria
- one order: every copy reaches the same blocks and state roots
- offline: a write works with no connection and is kept until it can be sent
- honest: a clashing write shows as conflicted, never silently lost or silently won
- simple: the fewest new rules on the chain

## Solution: the cloud orders; the chain ACL checks the submitting key only
The cloud node mines what it receives, in the order it receives it. A device keeps its own txs as pending, runs them locally, submits them in batches (`POST /submit`, answered per tx), and rebases on the cloud's blocks: a pending tx the cloud mined with the same status and logs is confirmed, with other ones conflicted, and one the cloud refused is refused. The chain's `ChainAccess` is checked against the key that signs the request. The sender of a tx inside it needs no chain role, so a broker device can submit a tx signed by someone else's key. What a sender may do is decided by the contracts (`Governance`-style allow-lists, owner checks).
Pros:
- Nothing to merge: the cloud's order is the order
- A device can send for keys it does not hold the chain role of; apps decide who may act
- Same copy everywhere, checked by hash and state root

Cons:
- A contract without version checks lets the later write win silently (risk R60)
- Pending txs live only on the device until synced (risk R59)

## Solution: every tx sender must be a chain writer
| criterion | score |
| --- | --- |
| oneorder | 4 |
| offline | 4 |
| honest | 4 |
| simple | 2 |

Pros:
- One place to look for who may write

Cons:
- Every key a user signs with needs a chain role, and a broker cannot submit for a key with none
- A second ACL beside each contract's own

## Decision
cloud-orders, with the chain ACL on the submitting key only. Decided with Aaron: contract ACLs (a governance contract the apps consult) own who may act; the chain ACL owns who may talk to the node.

Claude's call: outcomes are compared by status and logs (not state), so a tx that behaves the same way after a rebase is confirmed; one that does not is conflicted and the user decides.

## Consequences
- `POST /submit` answers per tx: mined, or refused with a code (`nonce`, `invalid`); a resend of a mined tx answers mined; the body is capped at 512 KiB (`413`) and 256 txs, so a block row stays under DO SQLite's 2 MB; a block row over 1.5 MB is a 400 before it is stored; `GET /blocks` pages at 100 blocks or 8 MiB.
- Behaviour changes in the worker: an undecodable tx is refused per tx (`invalid`), not a 400 for the request; an empty submit mines nothing; non-hex input is a 400; webevm checks nonce and funds only at mine time, so `ChainNode` prechecks them; a tx short of funds is retried in a second block of the same request, since an earlier tx may fund it. A server fault (any failure after mining, or a failed rebuild) answers 503, so a `Follower` keeps its txs pending through an outage; a tx-caused rejection stays 400.
- Known limits: a re-signed contract deploy, or a tx whose logs include the block number or time, always ends conflicted; `send` can wait behind a running `sync`; webevm 0.9.1 `loadState` does not reset accounts missing from the dump, so the Follower rebases on a fresh node (upstream, t-130).
- A self-governed allow-list contract is a later card (t-147).
- The chain ACL has three roles (t-152): read, write and deploy. Deploy (`GRANT_DEPLOY`, `ChainAccess.canDeploy`: a deployer or the admin) lets the submitting key create contracts. The worker checks it on the submitter, per tx, and refuses a creation (a tx with no `to`) from a submitter without it (`invalid`, "<signer> can't deploy contracts on this chain"). Factories are not checked: a contract may create contracts for any caller; apps govern that. `addDeployer` also adds a writer, and `removeWriter` also drops deploy. A chain whose `ChainAccess` predates the role has no `canDeploy`; there writers deploy (the fallback applies only when the function is absent, not on any other failure). evm.fun refuses a creation locally from a device without deploy.
- Risks R59 and R60.

---
id: ADR-0026
title: "Deploy codes live in root's Onboarding contract; the worker asks root, and only root vouches"
status: accepted
date: 2026-11-25
tags: architecture, chains, access, onboarding
decision: root-onboarding
---

## Goal
Let admins decide who may create a chain on the worker, with codes they can issue, time-limit, count and revoke, and see who redeemed what.

## Hypothesis
If the chain is the database, the worker needs no SQL for codes: it asks root one question, may this key create this chain, and the answer is already on chain.

## People
- Admins (issuers), who hand out codes
- Friends who redeem one and get a chain of their own
- The worker operator, who must not let a chain owner mint deployments

## Criteria
- dogfood: codes, redemptions and issuers live on root, not in worker SQL
- trust: the worker believes only root's Onboarding
- no lost use: a code is never spent with no chain to show for it
- simple: the fewest new moving parts

## Solution: Onboarding contract on root; root state is the token
`Onboarding(IAllows issuers)` on root: issuers `issue` (codeHash, label, expiry, uses 1-1000) and `revoke`; anyone `redeem(code, chainId)`, which spends a use and records a grant `chainId -> {by, codeHash, at}`. The worker reads `isDeployAllowed(signer, chainId)` (token introspection) and creates the chain only if true. Issuers are an `AllowList` (an `IAllows`: `allows(caller, subject, owner)`), seeded with the root admin key and governed by itself. The worker finds Onboarding through root's `Aliases.get("onboarding")` and publishes it as `root.onboarding` in `GET /health`. `POST /chains` gains a third form, `{ chainId, dump, setup, redeem? }`: the redeem tx is prechecked like a claim, mined on root, then the grant is checked and the chain created with id `chainId`. A failed create leaves the grant, so the app retries without `redeem`.
Pros:
- No worker SQL; codes, grants and issuers are on chain and readable by issuers
- A code is spent once and its grant survives a failed create (R53 closed for this path)
- `IAllows` is one function, so a Users/Groups/Policy allow-list can replace `AllowList` later without changing the worker

Cons:
- A 6-digit code can be brute-forced from its hash by whoever can read root (risk R62)
- A second issuer needs two entries: the AllowList and root `ChainAccess` writer, since issuing is a root tx

## Solution: the admin signs a ticket
| criterion | score |
| --- | --- |
| dogfood | 2 |
| trust | 3 |
| no lost use | 2 |
| simple | 3 |

Pros:
- No contract state for redemptions

Cons:
- A contract can't sign, so the admin would have to be online to issue
- Nothing on chain shows who redeemed what

## Decision
root-onboarding. Decided with Aaron (2026-11-25): the worker honours root's Onboarding only (other chains may hold their own for other purposes); evm.fun and its `claim` form are unchanged; the new app (`@evmb/app`, over `@evmb/workspace` and `@evmb/keys`) is local only for now, since mychain.dev fronts evm.fun.

Claude's call: refusals say why (`no such code`, `code expired`, `code used up`, `code revoked`, `bad code`, `bad chain id`, `chain id taken`, `issuers only`, `not allowed to create this chain`): a short-lived, rate-limited code gains an attacker nothing from them.

## Consequences
- An issuer must also be a root writer, because `issue` and `revoke` are root txs. A second admin needs the AllowList entry and a root `ChainAccess` writer entry (a README step for now).
- Root must stay read-closed and its readers trusted: a redeem puts the plaintext code on root, and `codes()` shows hashes of 6-digit codes (risk R62).
- Keys in the browser are encrypted at rest with a passphrase (risk R63).
- Not in this step: Users, Usernames, Policy, Groups, passkeys, moving evm.fun onto `keys`/`workspace`.
- Risks R62, R63; R53 noted.

---
id: ADR-0027
title: "A session key is checked per contract: the worker gates a non-member's txs by target"
status: accepted
date: 2026-11-27
tags: architecture, chains, access, sessions
decision: gate-by-target
---

## Goal
Let a site that isn't a chain member read and write one contract on your chain, with a key of its own, until the session expires or you revoke it, and nothing else.

## Hypothesis
If the chain's own ChainAccess answers "may this key touch this contract", the worker can enforce sessions without a second ACL, and a session key can never reach more than its grants name.

## People
- Chain owners, who approve a site's session with one of their keys
- Sites such as welive.here, which hold a session key and nothing else
- The worker operator, who must not let a session key widen what it can reach

## Criteria
- per contract: a session reaches only the contracts it was granted
- one ACL: the grants live in chain state, not in worker SQL
- old chains unchanged: a ChainAccess without sessions behaves exactly as before
- simple: the fewest new moving parts

## Solution: ChainAccess.canCall, checked per tx for non-members
ADR-0025's rule ("the chain ACL checks the submitting key only") is amended for a signer that isn't a writer. When the chain's `ChainAccess` has `canCall` and `sessions()` is set, the worker decodes each tx of a submit from that signer: a creation is refused (`<signer> can't deploy contracts on this chain`), and any other tx is mined only if `canCall(signer, tx.to, true, now)`, otherwise refused per tx (`invalid`, `<signer> can't write to <to> on this chain`). A new `POST /chains/<id>/call { to, data }` runs `eth_call` as the signer when `canCall(signer, to, false, now)`; members can use it too. `GET state`, `blocks`, `subscribe` and `nodes` stay members-only, so a session never widens chain-wide reads. `now` is the worker's clock, not the head block's timestamp.

| criterion | score |
| --- | --- |
| per contract | 5 |
| one ACL | 4 |
| old chains unchanged | 5 |
| simple | 3 |

Pros:
- One place to look (ChainAccess, which names the Session contract); the grants are on chain and revocable
- A writer's path is unchanged, and a chain without `canCall` (or with `sessions()` zero) behaves exactly as today
- A session that expired with no block since is still refused

Cons:
- The worker now decodes txs for session signers, so a bug there opens the chain (risk R82)

## Solution: the session key is made a chain writer
| criterion | score |
| --- | --- |
| per contract | 1 |
| one ACL | 3 |
| old chains unchanged | 4 |
| simple | 4 |

Pros:
- No worker change

Cons:
- A writer can write to every contract on the chain, so a site could reach anything
- Revoking means removing a chain role as well as ending the session

## Decision
gate-by-target. Decided with Aaron (2026-11-27): the gate owns per-contract read and write; a contract's own ACL covers only logic the gate can't. Your own devices stay chain members as today; `me` keys are made writers and deployers by Add key (they are members, not sessions).

Claude's calls: refusals name the signer and the contract (a refused session key learns nothing it couldn't try); the new marketplace entry `open-kv` has no writer list of its own, since the chain decides.

## Consequences
- `Session.allows` is true only when the session is not revoked, `at < expiry`, a grant for the target has the flag, and for a write `chain-write` is on. A resent tx the key already holds is gated too, and EIP-7702 txs are gated.
- A session key that is also a member is just a member: membership wins.
- Expiry is the worker's clock, so chain history can't show when a session stopped working (risk R83).
- Not in this slice: `live` ACLs, other key groups, self-sessions, the redirect flow, other algorithms (`docs/identity.md`).
- Risks R82 to R89.

---
id: ADR-0028
title: "Root is born with me: a KeyGroup can be a chain's admin"
status: accepted
date: 2026-11-27
tags: architecture, chains, access, identity
decision: root-born-with-me
---

## Goal
Start from one key, rotate it out, and have every device whose key is in `me` sign in to root, issue codes and deploy.

## Hypothesis
If a ChainAccess admin may be a KeyGroup, root can be born with `me` as its admin and the worker needs no admin list of its own.

## People
- Aaron, who deploys root and signs in from several devices
- The worker operator, who must not need to know who root's admins are

## Criteria
- many devices: each key in `me` has the admin's rights
- old chains unchanged: a plain-key admin behaves as today
- simple: the fewest new moving parts

## Solution: root is born with me
Bootstrap creates root with its usual two setup txs, then in one more block deploys `me` (KeyGroup), Profile, Session and Onboarding (issuers `me`), registers them in Aliases, sets sessions, and `setAdmin(me)` last. `ChainAccess.isAdmin(a)` is `a == admin` or `admin` is a KeyGroup with `a` as member; `onlyAdmin`, `canRead`, `canWrite` and `canDeploy` use it, so a key added to `me` is a writer, deployer and reader with no role of its own. `GET codes` follows `isAdmin` (on a ChainAccess without it, `admin()`). The worker's `ROOT_ADMIN` now only authorises creating root when there is none. Bootstrap reads only `GET /health`, so reruns after rotation send nothing.

Pros:
- Adding or removing a key in `me` is the whole of granting or taking away admin
- No AllowList, no worker admin check

Cons:
- Every request calls into the KeyGroup; one that reverts makes the chain refuse its members (risk R93)

## Decision
root-born-with-me. Claude's calls: the selector argument for `canCall` proposed in `docs/identity.md` is dropped; `Aliases.onlyAdmin` also follows `isAdmin` so `me` keys can register names.

## Consequences
- Amends ADR-0025 only in who counts as admin; its signer-only gate is unchanged. ADR-0027's session gate is unchanged.
- Chains and a root created before this keep a plain-key admin and their old Aliases; the new shape comes with a fresh deploy.
- After rotation the removed key's submit to root is refused per tx (sessions are on for root), not a 403.
- Not in this step: policy, thresholds, recovery, new chains born with `me` (`docs/identity.md`).
- Risks R90 to R93.
- approver: Aaron

---
id: ADR-0029
title: "Signed actions: a signature, not the sender, is the unit of authority"
status: accepted
date: 2026-11-28
tags: architecture, identity, contracts, signing
decision: signed-actions
---

## Goal
Add or remove a key on a chain, or revoke a session, with a key this browser doesn't hold (a wallet, `cast`, another site). The contract also allows a signed `Session.approve`, but the app's approval popup still needs a held key.

## Hypothesis
If KeyGroup and Session accept an EIP-712 signature from a member and any account may submit it, the signer can be anywhere and the app needs no key it doesn't have.

## People
- Aaron, with keys on several devices and in outside wallets
- A site like welive.here, whose key isn't in this browser

## Criteria
- any signer: the key is only needed to sign, not to submit
- safe to replay and to submit by anyone
- simple: one entry point, no pending-request contract

## Solution: act(Action, sig)
`SignedActions` (abstract; KeyGroup and Session extend it) has `act(Action{bytes data; bytes32 nonce; uint64 deadline}, bytes sig)`. It checks the EIP-712 signature, then calls itself with `data`, and `_sender()` returns the signer for that call (a transient `_actor`, so solc >= 0.8.28 / cancun). It emits `Acted(signer, nonce)`.

- Domain: name `mychain`, version `1`, chainId, verifyingContract and a per-instance `salt` given to the constructor, so a signature is for one contract on one chain. `eip712Domain()` (EIP-5267) lets a wallet or script read it.
- Nonces are random 32-byte values kept in a set, not a counter, so signatures can be made offline in any order and none blocks another.
- Anyone may submit. The signer is what counts, so the worker admits a non-writer's plain zero-value call whose data starts with the `act` selector, to a contract that answers `eip712Domain()` with name `mychain` (one `eth_call` per target per request). The sessions-off 403 applies only when no tx in the request is such an admitted act call; other txs from a non-writer are refused as before.
- Reverts: `expired`, `nonce used`, `bad signature`, `nested act` (an `act` inside an `act` is refused so the signer can't be switched mid-call). The inner call's own revert bubbles up.

Pros:
- Membership check is unchanged; only who the sender is changes
- The Signer seam (`packages/keys`) lets the app sign with a held key or hand a PendingAction to someone else

Cons:
- A signed action is a blob of bytes the signer must trust (blind signing, risk R95)
- Anyone can submit an act, so it is a free way to spend a chain's gas (risk R94)

## Decision
signed-actions. Claude's calls: the deadline is now + 1 hour; the app simulates the inner call before asking for a signature; for Add key and Remove, an unheld `by` key on a chain whose ChainAccess admin isn't its `me` group throws, since they need a ChainAccess role call that only a held key can send (approve and revoke have none, so they don't throw).

## Consequences
- Amends ADR-0025 and ADR-0027 only in who may submit an `act`; the sessions gate and signer-only reads are unchanged.
- KeyGroup and Session constructors take a salt; contracts deployed before this have no `act`.
- Needs solc >= 0.8.28 (cancun) for the transient `_actor`.
- Risks R94 and R95.
- approver: Aaron

---
id: ADR-0030
title: "Wallet, grant, signer: the app asks a wallet for a scoped grant"
status: accepted
date: 2026-11-29
tags: architecture, identity, signing, wallets
decision: wallet-grant-signer
---

## Goal
Let the app use any wallet (this browser's keys, a wallet at another URL, copy and paste) for identity actions through one interface, with the wallet choosing the key and the user's consent staying in the wallet.

## Hypothesis
If the app asks a wallet for a grant scoped to one chain, contract and set of functions, and the grant yields a signer that signs only inside that scope, any wallet is interchangeable and the app never needs to know where a key lives.

## People
- Aaron, with keys in this browser and in a wallet at another origin
- A site like welive.here, which will serve the same protocol as a wallet

## Criteria
- one interface for local, remote and manual wallets
- the wallet picks the key and decides when to ask the user
- a signature outside the grant's scope is impossible, even from a hostile page
- the app's own key stays out of the wallet

## Solution: Wallet -> Grant -> Signer (`@mychain/signer`)
`Wallet.grant(request)` returns a `Grant`; a grant gives a `Signer` whose `signTypedData` only signs inside the granted scope. `inScope` binds the hashed `Action`: primaryType `Action`, the exact types (no `EIP712Domain` override), the domain's chainId, verifyingContract and salt, and the selector (or, for a session grant, the `approve` target). A grant's scope must equal the request exactly, with functions compared as a case-insensitive set; no wider grant is accepted. Failures are `WalletError` codes the app maps to copy.

- Session-mode bounds: a session grant signs only a `Session.approve` on the scope's Session with `chainWrite` false, at least one grant, every grant's target the scope's contract, and an expiry at most 31 days away (the 30-day default plus a day's slack). Identity actions refuse a session-mode grant (revoking it) and need the wallet's own signature; wallet-local refuses a session-mode decision for a request without a Session. In wallet mode the inner call must be at least a selector long.

- Wallets sign typed data only. The app's own key (`o.me`) signs worker requests and transactions, and relays signed actions, since anyone may submit an `act` (ADR-0029).
- Implementations: `@mychain/wallet-local` (any KeyVault; grants remembered per origin, chain, contract and key, revoke forgets them; policies `auto` and `confirm`), `@mychain/wallet-window` (the `mychain-wallet/1` protocol over `postMessage`, `windowWallet` and `serveWallet`), and `memoryWallet` for tests. `examples/simple-wallet` serves wallet-local through wallet-window on 5181. A conformance suite is run against each.
- The wallet-window origin is the browser event's, never the message's; a message that supplies one is rejected. Grant ids are bound to the origin that got them. A popup reload or navigation ends the link. `popupLink.prime()` opens the popup synchronously in the click, so blockers allow it.
- Workspace: `Options.wallet`; `eligible(chain, contract, action)` returns the keys allowed to sign, today the chain's `me` members. The wallet's key must be eligible and its signature must be 65 bytes from that key; otherwise the refusal copy is shown and nothing is sent. `sessionGrant` covers data contracts. `submitSigned` is removed and no workspace method returns a `PendingAction`; copy and paste is a Wallet with a dialog.
- App: a wallet choice (This browser, A wallet at a URL, Copy and paste), on the identity card and the You page's keys card. The approval page still signs with this browser's wallet.
- The key store's `Grant` type is renamed `Unlocked`.

Pros:
- The workspace depends on `@mychain/signer` only (the app picks the wallet); wallets are interchangeable
- Scope is checked in the signer, not trusted to the caller
- `eligible()` is the one place the chain policy plugs in

Cons:
- A grant per contract, key and function set means more prompts than a wide grant (risk R96)
- A window wallet needs a popup and a live opener (risk R97)
- Revoking a session-mode grant only forgets it locally: it does not yet sign `Session.revoke` on chain, so the approval lives until its expiry (risk R98)

## Decision
wallet-grant-signer. Claude's calls: exact-equality grant scope; the wallet's key must be `eligible` and the signature 65 bytes from it; `prime()` on the popup link; `o.me` stays a `me` member and signs worker requests (it leaves `me` with the chain policy design); `browserWallet` prefers `o.me` among held eligible keys.

## Consequences
- Supersedes ADR-0029's Signer seam and `PendingAction`; its contract design (`act`, nonces, any submitter) is unchanged.
- Next: the chain policy (Aaron's model: one `allows(signer, target, action)` question replaces ChainAccess roles, Session grants and the worker gate); `eligible()` then asks the policy.
- Next phase: welive.here serves `mychain-wallet/1` (t-165); `@mychain/wallet-eip1193` later.
- Risks R96, R97 and R98.
- Plan 33 must make revoking a session-mode grant sign `Session.revoke` on chain before anything relies on session grants.
- approver: Aaron

---
id: ADR-0031
title: "Wallets by opaque id, deploy codes from a wallet, and a walkthrough"
status: accepted
date: 2026-11-29
tags: architecture, identity, wallets, onboarding
decision: wallets-by-id
---

## Goal
Show that mychain.dev only knows public keys and asks some wallet to sign: root's admin identity, including issuing deploy codes, moves from an imported ROOT key to the simple wallet, guided and checked by a walkthrough.

## Hypothesis
If the app looks wallets up by an opaque id, each key records its wallet id, and Onboarding takes signed actions, then a wallet the app never held a key for can run root, and a walkthrough that reads chain state can prove it.

## People
- Aaron, moving root from the ROOT key to a wallet
- A later app (welive.here as a library wallet, an eyam-style app) that reuses the registry

## Criteria
- the app never branches on how a wallet signs
- an id carries no meaning
- every walkthrough step passes only when chain state says so

## Solution: wallet registry, wallet id in the key, signed Onboarding, app-local walkthrough
- `@mychain/signer` `createWallets()`: `register(id, wallet, label?)`, `get(id)` returns `{ ok: true, wallet, label }` or `{ ok: false, reason: 'not-found' }`, and `list()`. One instance per app, not a global.
- The app registers `this-browser` ("This browser"), `manual` ("Copy and paste") and `simple-wallet` ("Simple wallet"; its URL is `VITE_SIMPLE_WALLET_URL`, default http://localhost:5181).
- A key's wallet id is stored in KeyGroup's existing `signingUrl` field (no contract change). An empty one falls back to `this-browser`; root's first key, recorded by setup with an empty id, and the imported ROOT key are held by `this-browser`.
- Workspace `Options { wallets, defaultWallet }` gains `walletOf(k)` and `signers(id, contract)`; actions take `signWith?`. Refusals send nothing: `No wallet "<id>" is set up in this app.` and `No key on this chain is held by <label>.`
- Onboarding extends SignedActions, with the constructor `(IAllows issuers_, bytes32 salt)`. Root's `me` members issue and revoke codes through `act`; `redeem` is unchanged. Needs a fresh local deploy (`make clear-local`, `make dev-services`).
- App: "Sign with" replaces the app-wide wallet setting and lists the wallets that hold an eligible key. Add key picks a wallet, then one of its keys.
- Walkthrough (approach B, app-local, modelled on the benchmarks wizard) in `packages/app/src/walkthrough`, opened from the profile menu's "Walkthroughs" item; `?auto=5s` advances once a check passes. "Root moves to a wallet" (`root-moves-to-a-wallet`) has six steps, each checked against the chain.

Pros:
- Wallets are interchangeable and a new one needs only a registration
- Codes follow the same grant path as identity actions
- The walkthrough is a repeatable proof

Cons:
- Wallet ids are app-local names (risk R99)
- Walkthrough progress lives only in the page; a reload restarts it
- Onboarding's constructor changed, so earlier deploys have no `act`

## Decision
wallets-by-id. Claude's calls: a registry instance per app; one built-in wallet (`this-browser`) for generated and imported keys rather than a separate `imported` one; the wallet id in `signingUrl`; an app-local walkthrough rather than a shared engine (approach B).

## Consequences
- Builds on ADR-0030 (Wallet, Grant, Signer) and ADR-0029 (`act`); replaces plan 32's single `Options.wallet` and the app-wide wallet setting.
- Thirteen follow-ups are on the board as t-167 to t-179.
- Risk R99.
- approver: Aaron

---
id: ADR-0032
title: "Key groups across wallets"
status: accepted
date: 2026-11-29
tags: architecture, identity, wallets, key-groups
decision: key-groups-as-aliases
---

## Goal
Show that a key group holds public keys from different wallets, and that key groups can be created, read, updated and removed, before the chain policy (plan 35) builds on them.

## Hypothesis
If key groups are Aliases entries of kind `key-group` and the key methods take a group, the existing KeyGroup contract, Aliases and the Chain keys card cover create, read, update and delete without a new contract.

## People
- Aaron, who wants key groups tracking their wallet ids as the primary thing
- The chain policy (plan 35), which points rules at key sets

## Criteria
- no contract changes; reuse KeyGroup, Aliases, `install()` and the Chain keys card
- no branching on wallet ids in app or workspace logic, except walkthrough checks
- every walkthrough step passes only when chain state says so

## Solution: Aliases entries of kind key-group, signed by their own members
- Workspace: `keyGroups(id)` lists Aliases entries whose recipe id is `key-group`, `me` first; `createKeyGroup(id, name, {raw, name, wallet})`; `removeKeyGroup(id, name)` unlists it (`me can't be removed`, `no such key group`; a contract can't be destroyed).
- `addKey` and `removeKey` take an optional `group`. A KeyGroup governs itself, so a group's changes are signed by its own members, narrowed to the chosen wallet as in plan 33. Writer and deployer roles are only for `me`.
- App: a Wallets card, a Key groups table (with the wallet mix per group) and New key group; its name opens the group's keys in the Chain keys card with a Wallet column and Remove group.
- Walkthrough "Key groups across wallets" (`key-groups-across-wallets`), four steps on plan 33's engine.
- The entity diagram in `docs/architecture.md` is the source of truth for how access resolves to keys and wallets.

Pros:
- No contract change; the same code serves `me` and any group
- Key groups from different wallets are shown and checked on the chain

Cons:
- Until the policy, a group governs itself, so any member can change it
- Walkthrough progress lives only in the page
- Overlapping key-set models remain (audit card t-186)

## Decision
key-groups-as-aliases. Claude's calls: signers read from the group's own rule rather than assumed to be `me`; unlisting rather than destroying on delete; roles stay with `me`.

## Consequences
- Builds on ADR-0031 (wallets by id) and ADR-0030; plan 35 (the chain policy, t-174) revises who may change a group.
- Card t-185; audit of access controls t-186.
- approver: Aaron

---
id: ADR-0033
title: "Wallets in the nav: key generators and key stores"
status: accepted
date: 2026-11-30
tags: architecture, wallets, keys, signer
decision: composed-generator-store
---

## Goal
Make generating and importing keys things a wallet offers, shown where wallets are (a Wallets section), instead of profile-menu actions that only work on this browser's keys.

## Hypothesis
If `Wallet` stays minimal (grant and sign) and gains two optional parts, `KeyGenerator` and `KeyStore`, every wallet (this browser, a popup, a future phone or library) can offer them without the app branching on wallet ids.

## People
- Aaron, who wants wallets in the nav with their keys, and Generate and Import on the wallets that can
- Wallet authors, who implement only what their wallet can do

## Criteria
- a wallet with neither part is complete; the app shows Generate and Import only when the wallet has them
- an imported private key never reaches the app from another wallet; the wallet takes it on its own screen
- wallets hold keys and sign; names, algorithms and wallet ids live in KeyGroup entries on chain

## Solution: optional `generator` and `store` on `Wallet`
- `@mychain/signer`: `KeyGenerator { algorithms; generate({ algorithm }) }` and `KeyStore { import() }`, optional `Wallet.generator` / `Wallet.store`; protocol ops `generate` and `import` (results `KeyInfo`); conformance cases for both; `memoryWallet` offers both.
- `localWallet(vault, policy, store?, keys?)` offers them over the vault. An unknown algorithm is `unavailable`; a cancelled import screen is `denied`.
- `windowWallet(open, { generator?, store? })` declares them; `serveWallet` relays them or answers `unavailable`. The simple wallet serves both, with its own import form (Import / Cancel).
- Internal `KeyStore` / `BrowserKeyStore` (`@evmb/keys`, wallet-local) renamed `KeyVault` / `BrowserKeyVault`, freeing "KeyStore" for the wallet capability. No behaviour change.
- App: a top-level **Wallets** section lists each registered wallet's keys, with algorithm, name and key groups from the selected chain's KeyGroup entries; Connect for popup wallets; Generate (algorithm picker) and Import… when the wallet has them. Generate and Import leave the profile menu; the You contact links to Wallets → This browser. A new This browser key becomes "You". Wallets are built once, so switching "You" keeps a connected popup.

Pros:
- Wallets stay small; capability is what is declared, not which wallet it is
- Metadata has one home (the chain), so wallets and the app cannot disagree
- Import keeps secrets inside the wallet

Cons:
- Every `unavailable` reads "<label> can't do that.", including a closed popup
- The simple wallet handles one import at a time; an empty or malformed key closes its form
- On a local chain the Wallets view shows only the key address (key groups are read on cloud chains)
- Only secp256k1 keys sign chain actions today

## Decision
composed-generator-store. Claude's calls: `store: true` and `generator: [algorithms]` as the popup registration options; `denied` for a cancelled import; a key in no key group shows its address and a dash.

## Consequences
- Builds on ADR-0031 (wallets by id) and ADR-0032 (key groups); supersedes nothing.
- Backlog: a passkey-PRF `UnlockProvider`; keys in other algorithms that sign chain actions (P-256 verification in contracts).
- Card t-188; backlog cards t-189 and t-190.
- approver: Aaron

---
id: ADR-0034
title: "Per-key protection on This browser"
status: accepted
date: 2026-11-30
tags: architecture, keys, wallets, security
decision: per-key-protection-on-own-screen
---

## Goal
Let This browser protect each key with a passkey, a passphrase or nothing, and stop the app prompting for a passphrase on first run.

## Hypothesis
If the protection is a property of each stored key (`StoredKey.ref`, already per key) and is chosen on This browser's own New key and Import dialogs, the shared wallet interfaces stay minimal and every key opens by the mechanism it was made with.

## People
- Aaron, who wants a choice of protection and no prompt on opening the app
- Users with a passkey authenticator (PRF), who can unlock without typing

## Criteria
- a fresh browser opens without a prompt (while "You" is a no-protection key)
- each key opens only by its own mechanism; a new secret must open a held key of the same mechanism
- `Wallet`, `KeyGenerator` and `KeyStore` do not grow a wallet-specific option

## Solution: the choice on the wallet's own screen
- `@evmb/keys`: `{ mechanism: 'none' }` replaces `unused`; `noneProvider` (random 32-byte secret in meta, never prompts) and `passkeyProvider` (one passkey per browser, WebAuthn PRF read from `create()` where the browser returns it, else from a second `get()` sheet; a cancelled sheet is `cancelled`; a second sheet refused right after creating reads "Passkey created — choose Create key again to finish."; no PRF is a readable error). Only a passphrase key that fails to decrypt is `Wrong passphrase` (re-asked); a passkey or no-protection key that fails is a readable error. `BrowserKeyVault` takes several providers; `generate(mechanism?)` and `importKey(k, mechanism?)` default to its own provider.
- `@mychain/wallet-local`: `LocalKeys` is `generate?()` and `import?()`, each running the host's own screen and returning an address or `null` (`denied`).
- App: a New key dialog and Import's dialog carry Protect with: Passkey, Passphrase, Nothing (default Passphrase; Passkey disabled without `PublicKeyCredential`); the first-run key uses nothing; This browser's key list labels each key. Lock forgets every unlocked signer.

Pros:
- First run never prompts; a user can still choose a stronger protection per key
- No change to the shared signer interfaces

Cons:
- A key protected with nothing is readable by anything that can read this origin's storage (XSS, extensions, local disk)
- Protection can't be changed after the key is made
- One passkey per browser; Passkey needs PRF support
- Opening the app doesn't prompt only while "You" is a no-protection key: with a passkey or passphrase "You", loading and signing after Lock prompt (the passkey sheet or the passphrase dialog; in Safari a passkey unlock not started by a click may fail and read as cancelled). A browser upgraded from before plan 37, whose first key is passphrase-protected, still prompts on load until its protection can be changed (t-192).

## Decision
per-key-protection-on-own-screen. Claude's calls: Passphrase as the default; Passkey disabled when unsupported; `LocalKeys` returns the address so the screen can carry the choice.

## Consequences
- Builds on ADR-0026 (keys in the browser) and ADR-0033 (generators and stores); supersedes nothing.
- Risk R63 notes "nothing" keys; backlog t-192 changes an existing key's protection.
- Card t-191 (folds in t-189).
- approver: Aaron

---
id: ADR-0035
title: "Key metadata in Key Entries; the chain bootstraps by deploy order"
status: accepted
date: 2026-11-30
tags: architecture, contracts, identity, keys
decision: key-entries-and-deploy-order-bootstrap
---

## Goal
Serve the app's key data from the selected chain: one place for a key's name, algorithm and wallet id, and a chain that is never empty.

## Hypothesis
If metadata lives in one `KeyEntries` contract guarded by the policy, and a key group holds only addresses, a new chain can be bootstrapped from one admin key by deploy order alone, with no special group kind and no upgradeable contracts.

## People
- Aaron, who wants the app's data served from the chain
- Admins, who register keys made on other devices

## Criteria
- one copy of each key's metadata
- a new chain (local ones too) starts with admins, policy and key entries
- no bootstrap special case, no proxies

## Solution: Key Entries guarded by the policy
- `KeyEntries` (`Guarded`): `register(key, publicKey, algorithm, name, walletId)`, `update`, `remove`; views `entry`, `entries`, `has`. `KeyGroup` keeps `Key { key, addedAt }` and `constructor(key, salt)`. `Policy` and `Guarded` follow plan 35's design; `setRule(..., 0)` clears a rule, and a key set that reverts or has no code counts as "no".
- Bootstrap by deploy order: `admins` KeyGroup (my key), `policy` (bootstrap: me), `keys` (guarded by the policy), rule `chain WRITE -> admins` (ends the bootstrap), my key's entry. A key with no entry shows as unregistered. `setupChain` is resumable; `createChain` runs it, so creating is all or nothing. Existing cloud chains show Set up this chain.
- `admins` governs (the Policy's default and Key Entries' writers). `me` stops being an Aliases name and becomes Profile's identity in plan 40; plan 38 leaves the `me`-alias code alone.
- Local chains can act: calls are applied to the stored dump, signed by the chain's admin.
- Sign with follows the policy for contracts the policy guards (Key Entries now); other contracts behave as before.

Pros:
- One source for key metadata; no circular dependency to break
- No proxies, no special group kind

Cons:
- Chains made before plan 38 are not migrated (`make clear-local`)
- Adding an unregistered key on a cloud chain asks for two wallet approvals
- Until plan 39 only Key Entries and the Policy itself are guarded

## Decision
key-entries-and-deploy-order-bootstrap. Claude's calls: adding a key to a group registers it when it has no entry; creating a chain is all or nothing; old-ABI chains show "predates key entries".

## Consequences
- Builds on ADR-0034 and plan 35's chain policy design; supersedes nothing.
- Plan 39 (t-194): Identity and rules on other contracts; plan 40 (t-195): Contacts from the chain.
- Card t-193; design `docs/superpowers/specs/2026-11-30-key-entries-bootstrap-design.md`.
- approver: Aaron

---
id: ADR-0036
title: "Reads never prompt; an explicit Sign in"
status: accepted
date: 2026-11-30
tags: app, keys, workspace
decision: reads-never-prompt-explicit-sign-in
---

## Goal
Open the app without a passkey sheet or passphrase prompt: a request for a key follows a click (Sign in, or an action).

## Hypothesis
If a signed read stops while "You" isn't open instead of unlocking, and the app offers Sign in in the app bar and in place of each stopped read, then opening the app never prompts and actions still prompt exactly as before.

## People
- Aaron, who gets the passkey sheet on every load
- Anyone whose "You" is protected with a passkey or a passphrase

## Criteria
- opening the app, and an idle lock while it's open, never prompt
- one prompt per Sign in, then the stopped reads run again
- actions prompt as part of their click, as today
- a key protected with nothing is never signed out

## Solution: reads stop with SignInNeeded; Sign in unlocks once
- `@evmb/keys`: `BrowserKeyVault.isOpen(a)` (a cached signer, or a `none` key; never prompts) and `onLock` (Lock and idle). `KeyVault.isOpen?` is optional; a vault without it behaves as before.
- `@evmb/workspace`: a signed request whose key isn't open throws `SignInNeeded` (`Sign in to read.`); every action unlocks first, with its own purpose; `isIssuer` is false and `follow` reports `signed-out` and stops while signed out.
- App: `signedIn` from `isOpen(me)` (on choose, after each unlock, on Lock); Sign in in the app bar and as `Sign in to read <chain>.`; Sign in unlocks with purpose `Sign in`, then the stopped reads, following and `isIssuer` run again.

Pros:
- The prompt always follows a click
- Small: no worker change

Cons:
- Signed out, cloud chains show Sign in instead of their data
- The real key still signs every read once signed in; idle lock still 15 minutes

## Decision
reads-never-prompt-explicit-sign-in. Claude's calls: `signedIn` starts true until checked (a `none` key never flashes Sign in); only an explicit Sign in re-reads everything the app shows (including reads made inside a page: contract events, an API, the approve popup); an action's unlock only re-checks the issuer role, so it never re-reads behind the action.

## Consequences
- Builds on ADR-0034 (key protection); supersedes nothing.
- Backlog: Sign in approves a session key (the worker accepts session keys for reads).
- Card t-197 (browser check); design `docs/superpowers/specs/2026-11-30-sign-in-design.md`.
- approver: Aaron

---
id: ADR-0037
title: "Remove the Copy and paste wallet"
status: accepted
date: 2026-11-30
tags: app, wallets, identity
decision: remove-copy-paste-wallet
---

## Goal
Keep the wallets the app offers to the ones that sign for you.

## Hypothesis
If the app registers only This browser and the Simple wallet, then Sign with and Add key stay shorter and no dialog asks anyone to sign by hand.

## People
- Aaron, who never used Copy and paste after the Simple wallet arrived

## Criteria
- `appWallets` lists `this-browser` and `simple-wallet` only
- a pasted address in Add key, New key group or Register key records wallet `''`
- a key already recorded as `manual` still lists, under that id, without error

## Solution: delete the wallet, its dialogs and its walkthrough step
- App: `manualWallet`, `ManualUi`, `WalletPrompt` and `SignDialog` are gone; the walkthrough step "Add a key by copy and paste" too.
- Workspace: `pendingAction` and `checkSignature` stay (`checkSignature` still checks a signature in the workspace).

Pros:
- Less code and one fewer choice
- No change to the signer, the wallets' packages or the contracts

Cons:
- Signing outside the app (cast, a script) is no longer offered
- A pasted address has no wallet: Key entries shows it as `—`, and key groups sign it through This browser, the default

## Decision
remove-copy-paste-wallet. Claude's call: a key left under `manual` is not migrated; it lists as `manual`, and `Workspace.walletOf` maps any wallet id not registered to the default wallet, so Sign with offers it there and it signs when that wallet holds the key.

## Consequences
- Supersedes the Copy and paste part of ADR-0029 and ADR-0030; the rest stands.
- Design `docs/superpowers/specs/2026-11-30-remove-copy-paste-wallet-design.md`.
- approver: Aaron

---
id: ADR-0038
title: "Contracts as apps"
status: accepted
date: 2026-11-30
tags: app, contracts, aliases
decision: contracts-as-apps
---

## Goal
Make a chain's contracts read as the apps on it: what's installed, what can be, and each one opening on what it's for.

## Hypothesis
If the app keeps one list of contract kinds, takes the installed list from Aliases and opens each app on its own view with the rest under a gear, then people find and use a chain's contracts without the Deploy grid, the contract list and the generic contract page.

## People
- Aaron, who asked for contracts to feel like apps on a phone

## Criteria
- One list of kinds (`key-group`, `policy`, `key-entries`, `profile`, `sessions`, `token`, `onboarding`, `http-api`, then the marketplace's), each with how it installs; a single already installed isn't offered again
- An Aliases entry's kind comes from its recipe; an unknown or empty one has the Custom look and opens on Read & write, without error
- Opening an app shows `Contracts / <name>` and its own view; the gear lists Permissions, Read & write, Events, ABI, Block explorer, APIs, Open in Studio, then Uninstall
- Uninstall removes only the Aliases entry and is refused for `me`, `admins`, `policy`, `keys`, `profile`, `sessions` before any prompt

## Solution: a kinds list, one Contracts screen, an app view with a gear
- App: `apps/kinds.ts` (kinds, `kindOf`, `available`), `AppsPage` (installed, then Available with + Install, Create your own), `InstallDialog` (one dialog for every kind), `AppView` and `GearMenu`; ContractDetail's sections become the Read & write, Events and ABI panels.
- Workspace: `uninstall(id, name)`; root's Onboarding registers with its recipe.

Pros:
- One place says what a kind is, how it installs and how it opens
- Aliases stays the only inventory; no new contract or storage

Cons:
- Block explorer shows only events (no sender, no transactions that emitted none) until the worker can scan a contract's transactions
- Open in Studio forks a built-in as one draft: the app bundles the built-in sources and flattens the file with its imports
- Root's Onboarding deployed before plan 41 has no recipe, so it shows as Custom until root is redeployed

## Decision
contracts-as-apps. Claude's calls: Uninstall also refuses `profile` and `sessions` (identity depends on them); kept names hide Uninstall rather than show it disabled; an HTTP API and root's Onboarding keep their existing pages as their own view; the HTTP API name defaults to `<target>-api` from the picked target.

## Consequences
- Rename, icon and position (display metadata in Aliases) is plan 42; the spec's later plans follow.
- Design `docs/superpowers/specs/2026-11-30-contract-apps-design.md`, mockup `docs/superpowers/specs/2026-11-30-contract-apps-mockup.html`, plan `docs/superpowers/plans/2026-11-30-plan41-contract-apps.md`.
- approver: Aaron

---
id: ADR-0039
title: "One app per kind; navigation in the URL query"
status: accepted
date: 2026-11-30
tags: app, contracts, navigation
decision: app-per-kind-deep-links
---

## Goal
Make a chain with many key groups or tokens read as a few apps, and make every view linkable and reachable with Back.

## Hypothesis
If each multi-instance kind is one app listing its instances, and the section, chain, app, instance and gear panel live in the URL query, then the Contracts grid stays short and people can share a link to any view and use Back and Forward.

## People
- Aaron, who asked for `Key groups` with `admins` as an instance, and for views to be deep-linked

## Criteria
- A chain with two key groups, a token and an unknown contract shows `Key groups 2 groups`, `Tokens 1 token`, `Other contracts 1 contract`, plus its singles
- Uninstalling a collection's last instance returns to the grid without that card
- `?s=contracts&on=<id>&app=key-group&item=admins&panel=events` in a fresh tab opens that panel once data loads; `item=nope` opens the Key groups table
- Back after opening an instance shows the collection table; Back again the grid
- `?code=` and `?chain=` links still open their dialogs; navigating keeps those params

## Solution: collections in the grid, navigation as query params
- App: `apps/group.ts` (`groupApps`, `place`) and `CollectionView`; `nav.ts` (`parseNav`, `formatNav`): `s`, `on`, `app`, `item`, `panel`, other params kept. App writes its navigation with `pushState` on clicks and `replaceState` on load and when a missing level is dropped; `popstate` restores it. AppView's gear panel is a prop.

Pros:
- Any view is a link; Back and Forward work without a router dependency
- Collections keep the grid one card per kind

Cons:
- Create your own and the editor aren't in the URL (a draft isn't a place to link to)

## Decision
app-per-kind-deep-links. Claude's calls: `on` for the chain id (`chain` is the shared-chain link); a market kind's app is `market:<id>` so it can't clash with a built-in id or an alias; `s` is always written; a missing app or item is dropped only once the chain's contracts and the marketplace index are read; the default panel (Read & write, or an own view's body) is not written to the URL, so choosing it adds no history entry; a missing wallet id falls back to This browser.

## Consequences
- Plan 42's labels, icons and positions are per instance; a collection card looks like its kind.
- Design `docs/superpowers/specs/2026-11-30-contract-apps-design.md` (Addendum: one app per kind; deep links), plan `docs/superpowers/plans/2026-11-30-plan41b-app-per-kind-deep-links.md`.
- approver: Aaron, for the spec addendum (one app per kind; deep links). The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0040
title: "The contracts decide who may act"
status: accepted
date: 2026-11-30
tags: app, workspace, permissions, contracts
decision: contracts-decide
---

## Goal
Answer every permission question from the chain's contracts, the same on every chain, and show an action you can't take with the reason instead of hiding it.

## Hypothesis
If install, deploy and retry ask the chain's `ChainAccess.isAdmin(You)`, a key group's changes its `isMember`, and Key entries the policy, with no branch on where the chain runs or who created it, then the ＋ that went missing (a local chain compared "You" with the key recorded as its creator, after Generate had switched "You") can't go missing again, and adding a key to `admins` is all it takes to make it an admin.

## People
- Aaron, who asked that local and deployed chains be governed alike by their Solidity logic, and reported the missing ＋

## Criteria
- A local chain created by key A, "You" switched to key B (not in `admins`): the ＋ is disabled with `Only members of admins can add here.`; after A adds B to `admins` it is enabled
- A chain created before plan 44 (a single-key admin): the reason names that key (`Only <short key> can add here.`)
- Deploy or Retry by a key that isn't the chain's admin is refused with the same copy, not "deployed by another key"
- Generate in Wallets leaves "You" unchanged; the profile menu lists the new key

## Solution: one admin check, read from ChainAccess
- Workspace: `adminOf(id)` (`{ ok, admin, group? }` from ChainAccess `isAdmin`/`admin()` and the admin's Aliases name), `canInstall` = `adminOf().ok`, `adminRefusal(v)` for the copy; install, Set up this chain, deploy and retry refuse with it. `byOther` and every permission use of `ChainRecord.by` are gone. A new chain's bootstrap calls `ChainAccess.setAdmin(admins)`.
- App: holds the selected chain's admin answer and reason; CollectionView's ＋ and AppsPage's `+ Install` show disabled with it (`title`, and AppsPage's note); KeyGroupMembers' ＋ is disabled `Only members of <group> can change it.` when no held wallet has a member key; KeyEntriesCard's ＋ is disabled `Only admins can change key entries.` when no held wallet may write it; signed out stays `Sign in to add`. The chain picker and chain page show `You: Admin` from the same read; the chain list no longer claims a role. A generated or imported key no longer becomes "You".

Pros:
- One rule for local, deployed and shared chains; the UI says why instead of leaving a gap
- Governing by `admins` means granting admin is adding a key to a group, no new UI

Cons:
- The chain list's rows no longer show `· Admin` (it would be a guess without a read per chain)
- Existing chains keep their single-key admin (no UI to repoint it)

## Decision
contracts-decide. Claude's calls: Generate (and Import) no longer switch "You" (in the approved design, marked there as Claude's call); the first run's generated key still becomes "You", as the only key; the app reads `adminOf` once per chain and key (an unfinished chain can't install, with `This chain wasn’t created; retry its deploy first.`, as the workspace refuses it); the admin answer is re-read after a change on the chain (so adding "You" to `admins` enables the ＋) and is read for the selected chain in every section (the picker shows it); a ＋ whose signers are still being read stays hidden rather than flashing a refusal; one precedence for the reason everywhere: the chain's, else `Sign in to add` signed out, else `You don’t have Deploy permission…`; Uninstall in the gear and Add API show disabled with it too (kept names still have no Uninstall); the chain list drops `· Admin`.

## Consequences
- Known limit: a deployed chain's cloud ChainAccess admin is the key that deployed it, so `admins` governs a chain only while it is local; to be addressed in design B (one way of talking to every chain); resolved by ADR-0042 (a deployed chain keeps its own ChainAccess).
- The worker is unchanged (it already reads ChainAccess); root's access codes stay with Onboarding's issuers group.
- A retry's 403 (`not allowed to create this chain`: the first attempt never reached the worker, so no grant) puts the record back to `local`, so it can be deployed again; it runs only after `adminOf` found "You" an admin, never by comparing with `by`. Cost: another admin's 403 resets a chain whose grant was the deployer's, who then needs a fresh code (final-review re-ruling).
- A cloud chain's `adminOf` is signed reads through the worker (`info`, then `POST call` eth_calls to Aliases and ChainAccess), not a state download.
- Design `docs/superpowers/specs/2026-11-30-contracts-decide-design.md`, plan `docs/superpowers/plans/2026-11-30-plan44-contracts-decide.md`.
- approver: Aaron, for the design. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0041
title: "The same on every chain"
status: accepted
date: 2026-12-01
tags: app, workspace, contracts, architecture
decision: same-on-every-chain
---

## Goal
The smart contracts hold the logic, and the app behaves the same on a local, deployed or shared chain; "deployment" depends only on whether the deploying key can redeem an access code against root's Onboarding.

## Hypothesis
If every contract kind is offered on every chain and only the contracts refuse, and the app reads a chain through one path whose transport (dump or worker) can't change the answer, then a screen that branched on `ChainRecord.status` or on `chain.id === 'root'` has nothing left to branch on, and a chain never loses a feature because of where it runs.

## People
- Aaron: "We really need to get to a simple place, where the smart contracts hold the logic, and our 'deployment' logic only depends on whether the deploying contract is able to successfully redeem an access code against an onboarding contract: that the on-chain check logic passes (the code hashes and remaining allocations and ttl all pass)."

## Criteria
- A local chain: Set up identity installs Profile and Sessions; the Identity card shows keys; site approvals list it
- Root's chain page shows Identity and Access like any chain, governed by its ChainAccess
- A grant on a local chain lands in the dump's ChainAccess; its Access list is read from there
- Signing with another wallet's key on a local chain signs with that key, not "You"
- Onboarding installs on any chain; on a non-root one its view says `The server accepts codes only from root's Onboarding.`

## Solution: audit the where-it-runs branches and remove them
- Entity diagram (`docs/architecture.md`) redrawn from the contracts and the workspace bootstrap; Identity marked `not built (plan 39)`.
- Fixed in plan 46 (audit smells #2 to #11): `lookup` no longer returns null on a local chain and reads `access` from the chain; Profile and Sessions are no longer `can: cloud`; the app loads identity for every chain; the Identity card and its `Identity needs a cloud chain.` copy are gone; Identity and Access are no longer hidden on root or on local chains; `access`, `grant`, `revoke`, `accessTxs` and `groupAdmin` work on a local chain through the dump (`calls`); the approval page lists root and local chains; `act` on a local chain honours `signWith` and the eligible-key check; the wallet page loads key groups for every chain; Onboarding installs on any chain (`Onboarding can only be installed on Root.` is gone).
- Approved exceptions (no branch on status or root id beyond these): root's Onboarding as the code issuer; opening someone else's chain (needs the worker); the `unfinished` install refusal; presence fields (`seenAt`, `behind`), shown `—` on a local chain; and `Works after you deploy.` on the API page's copyable URL and on site approvals (a worker URL, a worker-side origin check), where a local chain keeps Try it.

Pros:
- One answer per question, from the contracts; the local chain is a full chain
- Less code that has to be kept in step with the worker

Cons:
- Until plan 47, deploying a local chain still created a new ChainAccess and Aliases with the deploying key as admin, so local `admins` and grants didn't carry over (resolved by ADR-0042)

## Decision
same-on-every-chain. The deploy half, the worker keeping the chain's own ChainAccess and Aliases so that deploy depends only on redeeming a code against root's Onboarding, lands in plan 47 (not in this plan). Claude's calls: the wording `Works after you deploy.` and `The server accepts codes only from root's Onboarding.`; presence columns show `—` on a local chain; keeping Try it on a local chain's API; the list of approved exceptions above.

## Consequences
- Known limit until plan 47, resolved by ADR-0042: deploy replaced the chain's ChainAccess and Aliases (risk R71, closed), so identity and sessions were off after deploy. A deployed chain now keeps its own ChainAccess and Aliases, and the approval page says `Works after you deploy.` again.
- Supersedes the "cloud only" notes for Identity in the app and workspace READMEs.
- Plan `docs/superpowers/plans/2026-12-01-plan46-same-on-every-chain.md`.
- approver: Aaron, for the principle and the audit items listed (the diagram redraw, every kind on every chain, smells #2 to #11). The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0042
title: "Deploy keeps the chain"
status: accepted
date: 2026-12-01
tags: node, workspace, app, playground, deploy, contracts
decision: deploy-keeps-the-chain
---

## Goal
A deployed chain is served with its own ChainAccess and Aliases, and a chain is created only when its deploying key has redeemed a code against root's Onboarding.

## Hypothesis
If the create request carries the chain's dump and its Aliases address, and the worker reads `Aliases.access()` from that dump instead of mining a fresh set-up pair, then `admins`, grants, the sessions pointer and identity carry over to the deployed chain with nothing to copy, and the only rule left for deploying is the on-chain redeem.

## People
- Aaron: "our 'deployment' logic only depends on whether the deploying contract is able to successfully redeem an access code against an onboarding contract: that the on-chain check logic passes (the code hashes and remaining allocations and ttl all pass)."
- Aaron chose approach A: the worker adopts the chain's own contracts, one Onboarding rule, and the evm.fun playground moves onto it.

## Criteria
- A local chain with `admins`, a reader grant and identity, once deployed: the same ChainAccess admin (`admins`), the reader and `sessions` are in force on the worker; no names are copied and there is nothing to retry
- A create whose `aliases` isn't an Aliases contract in the dump (an EOA, a token): `400` `aliases is not an Aliases contract in this chain`, and the code is not spent when no redeem was sent
- A create with a granted chain id but another signer: `403` `not allowed to create this chain`
- The playground deploys a chain that had none of our contracts: it gets ChainAccess and Aliases with its key as admin, then deploys with a code redeemed on root's Onboarding
- Root bootstrap still creates root (the root admin, no code)

## Solution: send the chain as it is; one deploy rule
- `CreateChainRequest = { dump, aliases, chainId?, redeem? }`. The worker checks that `aliases` and `Aliases.access()` have code in the dump, records both, and mines nothing. There is no check that the signer is the admin.
- One deploy rule: a non-root chain is created only when root's `Onboarding.isDeployAllowed(signer, chainId)` is true, after the signed `redeem` when one is sent. Root is created by the root admin without a code. The `claim` form (codes on root's ChainAccess) is gone from the router, the client and `NodeClient.createChain`. `claimTx` stays, because joining a chain claims an invite on that chain's ChainAccess.
- `prepareChain(account, dump?)` (`@evmb/node`, client side) installs ChainAccess and Aliases into a dump, or into a fresh chain, with `account` as admin. Root's bootstrap, the scripts, the tests and the playground use it.
- Workspace and app: `create` sends `{ dump, aliases, chainId, redeem }`. `copyNames`, the `names not copied` state, `Retry copying names` and plan 46's deploy caveats are gone.
- Playground (`packages/web`): Deploy prepares a copy of the chain (its key is ChainAccess's admin), redeems the code on root's Onboarding for a new UUID, uploads that copy, and replaces the browser's chain with the worker's dump. Cloud → Issue a deploy code issues on root's Onboarding, and its list reads Onboarding's `codes()` and `grants()`.

Pros:
- Governance, grants and identity survive deploy; the deployed chain is the local chain
- One deploy rule, decided on chain; less worker code (no set-up check, no claim form)

Cons:
- Chains already deployed with the old set-up keep their worker-made pair (not migrated)
- The worker trusts the dump's ChainAccess: a dump whose admin is another key is that key's chain

## Decision
deploy-keeps-the-chain (approach A). Claude's calls:
- The request names the Aliases address instead of the worker scanning the dump for it.
- There is no signer-is-admin check.
- A redeemed code with a bad dump or a non-Aliases `aliases` is `502 chain not created: …`, and the grant stays, so the body can be resent without `redeem`. Without a redeem, the target's own `4xx` passes through.
- The playground leaves the browser chain untouched until the cloud chain exists. It prepares a copy, and the worker's returned dump, which holds that copy's ChainAccess and Aliases, replaces the browser chain as before. It does not `replaceState` with the prepared dump first. A refused code therefore changes nothing, and a retry does not install a second pair.
- The playground normalizes a typed code (it drops spaces and `-` and upper-cases) and generates 6-digit codes, as the app does.
- The playground's code issuing moved to Onboarding. Without that move it could only issue codes that no longer deploy.

## Consequences
- Resolves ADR-0041's known limit and closes risk R71.
- The worker's claim path is gone: `GET /chains/root/codes`, `ChainService.redeem`, `recordRedeem` and the `redeems` table are removed. Onboarding's codes are read with `POST /chains/root/call`. `inviteTx` now defaults to `GRANT_READER`; `GRANT_CREATE_CHAIN` invites are refused by join.
- The playground keeps `{ chainId, prepared }` after a `502` and Try again resends them without `redeem`, as the workspace does.
- Design `docs/superpowers/specs/2026-12-01-deploy-keeps-the-chain-design.md`, plan `docs/superpowers/plans/2026-12-01-plan47-deploy-keeps-the-chain.md`.
- approver: Aaron, for the design and approach A. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0043
title: "A new chain's governor is chosen"
status: accepted
date: 2026-12-01
tags: app, workspace, identity, architecture
decision: new-chain-governed-by
---

## Goal
Whoever creates a chain chooses which key governs it, instead of "You" always doing.

## Hypothesis
If `createChain` takes the governing key, its wallet and its name, and that key signs its own Key entry through its wallet, then `admins` holds the chosen key, and "You" (which only sends the block) gains no power from creating the chain.

## Criteria
- Governed by a key in another wallet: `admins` is that key, the entry's wallet is that wallet, "You" is neither a member nor an admin
- A cancelled approval in the chosen wallet: no chain is saved
- No choice made: the default wallet and "You", named for the wallet's label

## Solution
- `createChain(name, desc, gov?: { wallet, key, name })`; the New chain form's `Governed by` picks a `Wallet`, one of its `Key`s and a `Name for this key` (the wallet's label until edited), reusing Add key's wallet and key picker without the paste field (the governor must sign).
- The block is still sent by "You", all or nothing; the chosen key's `register` goes through `keys.act` signed by it (This browser: from the key store, no popup; a popup wallet is primed in the Create chain click).

## Consequences
- Claude's calls: the copy `Governed by`, `Wallet`, `Key`, `Name for this key`; no paste field; the name defaulting to the wallet's label.
- Design `docs/superpowers/specs/2026-12-01-new-chain-governed-by-design.md`.
- approver: Aaron, for the design. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0044
title: "Key groups link to what they control"
status: accepted
date: 2026-12-01
tags: app, workspace, contracts, architecture
decision: group-linkage
---

## Goal
From a key group, see what it controls and reach each key's entry; from a guarded contract, see which group governs it; and choose (or make) the governing key when creating a chain.

## Hypothesis
If Policy keeps a reverse index of its rules by key set, then one read answers "what does this group control?", `ruleOf` already answers "who governs this contract?", and the app can link key groups, key entries and contracts through its existing URL navigation (`app`, `sel`) with no state of its own.

## People
- Aaron: "a clear linkage from the wallet-owned keys, to then be able to add that to a 'key group' which controls the 'key entry' smart contract … a 'Key Group' can show the groups it controls (i.e. Key Entries), and an 'edit' link on a key to create or update its entry in the key entries contract."

## Criteria
- A rule moved from group A to group B leaves A's `rulesFor` and appears in B's; a cleared rule leaves nothing behind
- A new chain: `admins` controls `all contracts · write`; Key entries shows `Governed by admins`
- `Edit entry` on a member with no entry opens Key entries with that key's drawer offering Register; with an entry, Edit
- `＋ New key` in New chain makes a This browser key and selects it; cancelling the protection prompt changes nothing

## Solution
- Contracts: `Policy.rulesFor(IAllows keySet) → Rule[]`, kept by `setRule` and `clearRule` with swap-and-pop (order not stable). `rules()`, `ruleOf`, `allows`, lock-out and bootstrap unchanged.
- Workspace: `controls(id, keySet)` (`ControlView { target, alias?, action, label }`, sorted) and `governedBy(id, contract)`.
- App: a key group's **Controls** section; **Edit entry** on member rows and in the member drawer (a link: Key entries' alias `keys`, `sel` the key, lowercase); Key entries' drawer for a `sel` with no entry, with **Register** (prefilled; disabled with why, plan 44); **Governed by** under a guarded contract's title; New chain's **＋ New key** for This browser.
- Policy changed, so a fresh local deploy (`make clear-local`, `make dev-services`); no migration.

Approaches:
- A. A reverse index in Policy (chosen): one read per group; the list is that group's rules only. Cost: a fresh local deploy, and more storage writes per `setRule`.
- B. Scan `rules()` in the app and group by key set: no contract change, but O(rules) per view, and every group view reads every rule.

## Decision
A reverse index in Policy (approach A). Claude's calls:
- A reverse index rather than scanning, because Aaron asked for O(1) contract queries.
- A selector rule shows the function name from a built-in's ABI, else the 4-byte selector (marketplace and draft contracts show hex).
- `Edit entry` is shown to everyone; Key entries' actions carry plan 44's disabled-with-reason.
- Edit entry is a real link (open in a new tab works); a plain click navigates in place.
- A `sel` in Key entries that isn't an entry stays open with Register (only a `sel` that isn't an address is dropped).
- Register is prefilled under This browser only when this browser holds the key (another wallet may need a popup, which can't open outside a click); otherwise the key is pasted.
- `governedBy` asks the contract's `policy()` first (as `eligible` does), so a self-governing contract (a key group) isn't reported as governed by the chain-wide rule; the app's Governed by line shows its answer.
- ＋ New key is offered only for wallets that generate without a popup (This browser).

## Consequences
- Local chains made before plan 49 have a Policy without `rulesFor`; Controls says `This chain’s policy predates key group links; create a new chain.` (the same on every chain). Run `make clear-local`.
- Design `docs/superpowers/specs/2026-12-01-group-linkage-design.md`, plan `docs/superpowers/plans/2026-12-01-plan49-group-linkage.md`.
- approver: Aaron, for the design and approach A. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0045
title: "Where a key is used; change its protection; rename a wallet"
status: accepted
date: 2026-12-01
tags: app, workspace, contracts, keys, architecture
decision: key-use
---

## Goal
From a This browser key's drawer, see every chain where the key is used (its Key entry and the key groups that hold it), change how the key is protected, and rename a wallet on this device.

## Hypothesis
If the chain's Aliases also keeps a membership index that key groups report into, then one read per chain answers "which groups hold this key?", and with `KeyEntries.has`/`entry` the drawer can list every chain's use without reading any group's members. Protection is a local re-encryption, and a wallet's name is a local label, so neither touches a chain.

## People
- Aaron: "add an option to update the protection", "be able to edit the 'this browser' name", and "O(1) query the chains … to see where the key is used … if it's in multiple places, we can show all of them"; "Add the reverse index now too, go ahead".

## Criteria
- A key removed from a group leaves `groupsOf`; a key in two groups lists both; a group's first (constructor) key is listed
- `keyUse` over two chains reports each chain's entry and listed groups; an unlisted contract that reported the key is not shown
- `reprotect` none → passphrase → none keeps the address and the key still signs; a cancelled prompt leaves the stored key unchanged
- Renaming This browser survives a reload, and New chain's default key name uses the new label

## Solution
- Contracts: `Aliases.joined(key)` / `left(key)` record `msg.sender` as a group holding `key` (`joined` twice is a no-op, `left` without a record is a no-op), `groupsOf(key) → address[]`; O(1) per change (swap-and-pop with a 1-based position map). `KeyGroup(key, salt, index)` reports its first key, each `add` and each `remove` to `index` (zero: no reports). Every KeyGroup the workspace deploys gets the chain's Aliases.
- Workspace: `keyUse(key) → KeyUse[]` (`{ chain, name, entry?: { name, walletId }, groups: { name, address }[] }`), per chain one `has` (and `entry` when registered) and one `groupsOf`, kept to listed key groups; a chain that can't be read is left out.
- Keys: `BrowserKeyVault.reprotect(a, m)`: unlock with the current mechanism (a cached signer can't give back its private key, so this asks even when open, unless it's `none`), encrypt under `m` (a passphrase must open the passphrase keys already held, as `add` checks), store with the same address and `createdAt`; plaintext zeroed; any failure or cancel leaves storage as it was; the cached signer stays.
- App: the key drawer's Protection has `Change ▾` (`Passkey`, `Passphrase`, `No protection`), and the Keys table re-reads after; **Used on** lists each chain with the entry's name or `not registered` (a link to Key entries with `sel`) and its groups (links to each group's app), else `Not used on any chain yet.`. A wallet's page has a pencil (`Rename`, on hover or focus) by its name; names are kept in this browser's localStorage (`evmb-wallet-names`) and applied when the wallets are registered; blank restores the wallet's own name.
- Aliases and KeyGroup changed, so a fresh local deploy (`make clear-local`, `make dev-services`); an older Aliases keeps no index and its chains show no groups.

Approaches:
- A. The index in Aliases (chosen): Aliases is deployed before `admins`, so the first group can report into it; no new contract, alias or app kind.
- B. A separate KeyIndex contract: a cleaner single purpose, but a new alias and kind, and the bootstrap order changes.
- C. Ask each group `isMember`: no contract change, but one read per group.

## Decision
The index in Aliases (approach A). Claude's calls:
- The index lives in Aliases, not a separate contract.
- Any contract can report into the index (a group reports from its own constructor, before it is listed); readers filter to listed key groups. Ceiling: a hostile contract can make a key's list longer.
- Rename applies to every wallet, not only This browser (same code).
- `reprotect` always asks for the current unlock (unless `none`), rather than keeping private keys in memory to skip it.
- Group links in Used on open the group as an item of Key groups (`app=key-group&item=<name>`), the shape the URL navigation already uses for collections.

## Consequences
- Closes t-192: a key's protection can be changed after it is made.
- Key groups created on a chain whose Aliases predates plan 50 report to no index (the workspace passes zero, since that Aliases has no `joined`), so they never appear in Used on; a fresh local deploy indexes everything.
- `reprotect` re-reads the stored key just before writing; one removed or re-encrypted while a prompt was open fails with KeyNotFound and isn't written back.
- `keyUse` leaves out only chains that can't be read (removed, gone, no access); signed out it rejects with SignInNeeded, and Used on says `Sign in to read where this key is used.`
- Names already written in Key entries don't change on a rename; chains record the wallet's id.
- Design `docs/superpowers/specs/2026-12-01-key-use-design.md`, plan `docs/superpowers/plans/2026-12-01-plan50-key-use.md`.
- approver: Aaron, for the design and approach A. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0046
title: "Display metadata in Aliases: label, icon and order"
status: accepted
date: 2026-12-01
tags: app, workspace, contracts, architecture
decision: alias-meta
---

## Goal
Each installed contract has a label, an icon and a place in the order, the same for everyone on the chain, shown wherever the app names or lists it, and the chain admin can change them.

## Hypothesis
If the chain's Aliases keeps a small JSON meta per entry, read in one extra call per chain, then every view can show labels, icons and order without a new contract, and the alias stays the stable key for links and lookups.

## People
- Aaron: the contract-apps design's plan 42 (approved): Aliases gains `meta`/`setMeta`, the gear's **Rename, icon & position**, up/down arrows on the opened app (no drag and drop yet), and old Aliases keeps working.

## Criteria
- Removing an alias in the middle keeps `metas()` aligned with `all()`
- `move` at either end writes nothing; down then up restores the order
- An old Aliases (no `metas()`): `contracts()` still lists every contract with `meta: {}`; the app hides the gear item
- Renaming `admins` changes what the grid, breadcrumb, Controls and Key entries' "In key groups" show, but links still use `admins`

## Solution
- Contracts: Aliases `meta(name) → string`, `setMeta(name, meta)` (`onlyAdmin`; an unknown name reverts `no such alias`) and `metas() → string[]` in `all()` order. `all()` and the `Alias` struct keep their shape; removing an alias clears its meta.
- Workspace: `ContractView.meta: { label?, icon?, position? }` (always present; `{}` when none, invalid, or `metas()` can't be read). `byPosition` sorts: lower position first, the rest after in Aliases order. `setMeta(id, name, meta)` merges into the stored JSON (unknown keys kept); `move(id, name, -1 | 1, among?)` moves past the neighbour in that order (with `among`, the next name in it): up inserts just before it, down swaps; in one block, as the chain admin. `metaSupported(id)` is false on an older Aliases. `keyUse` groups carry their `label`; `keyGroups` carry their `meta`.
- App: one helper, `labelOf(contracts, alias)`, names a contract wherever the app shows one: the grid card, the app's title and breadcrumb, a collection's rows, Controls, Governed by, Permissions, the key drawer's and Key entries' "In key groups", and Used on. Also the APIs card, Install's contract pick, Approve's contract choice, and the chain page's Key groups card and opened group heading. Links, URLs and lookups keep the alias. `iconOf` takes the meta's icon when it is one of `TYPES`' ids, else the kind's. The grid (an app sits where its first contract sits) and a collection's rows follow `byPosition`. A collection card keeps its kind's look. The gear's **Rename, icon & position** (first, admin only, hidden when `metaSupported` is false) opens a dialog with **Label** and an **Icon** picker; **Move up** / **Move down** beside the opened app's title (admin only, disabled at the ends).
- Aliases changed, so a fresh local deploy (`make clear-local`, `make dev-services`).

Approaches:
- A. Meta in Aliases, keyed by name, read with one `metas()` call (chosen).
- B. Extend the `Alias` struct: `all()` changes shape and every reader breaks on older chains.
- C. Keep meta in this browser: not shared, and per-user layouts are a non-goal for now.

## Decision
Meta in Aliases (approach A). Claude's calls:
- Metas are keyed by name (`keccak(name)`), not by index, so remove's swap-and-pop can't misalign them; `metas()` returns them in `all()` order.
- The first `move` renumbers every contract: each gets its index in the current order as its position, and only those whose position changes are written (two for an adjacent move; an up-move past skipped names rewrites every contract between the two places). Swapping two positions alone is wrong while others have none.
- The Aliases deploy gas went from 1.5M to 3M (the contract grew).
- A chain with no Aliases yet counts as supporting meta (`metaSupported` true): its first install deploys the current Aliases.
- The arrows also need `metaSupported`, like the gear item; the dialog stores no icon when the kind's own is picked; a blank label clears it (a whitespace-only one shows the alias); a label is at most 40 characters in the dialog.
- `move` takes `among`, the names the user sees, so a click always passes the visible neighbour: up inserts just before it (a collection passed over keeps its rows' order), down swaps with it (a row moving down never moves its collection's anchor ahead of others).

## Consequences
- Chains with an older Aliases keep working without metadata: labels are alias names, no gear item and no arrows, no refusal message. A fresh local deploy gets the new Aliases.
- The first move on a chain with many contracts sends one `setMeta` per contract in one submit.
- Moving moves what the user sees: `move(id, name, dir, among)` skips names not in `among` (up inserts before the neighbour, down swaps) (an instance: its collection's rows; a single: the grid's apps, each by its first contract), while the renumbering still covers every contract. The arrows' ends come from the same list.
- Design `docs/superpowers/specs/2026-11-30-contract-apps-design.md` (Plan 42), plan `docs/superpowers/plans/2026-12-01-plan42-alias-meta.md`.
- approver: Aaron, for the design. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0047
title: "Aliases as an app: a table to edit every contract's label, icon and order"
status: accepted
date: 2026-12-01
tags: app, workspace, node, contracts
decision: aliases-app
---

## Goal
See Aliases among the chain's contracts, with its own table of every installed contract, and use it to change each one's label, icon and order.

## Hypothesis
If every chain's bootstrap registers Aliases in itself, then it is an ordinary installed contract (a grid card, the gear, a label and icon) and its app can be a table over plan 42's metadata, with no special case in the app.

## People
- Aaron: "see 'Aliases' in our Contracts, with a custom table UI, and … use it to support an edit function so we can change the icon, name, etc on our contracts." Approved the design with option 1 (self-register at bootstrap).

## Criteria
- A new local chain, a new cloud chain and root all list `aliases` after bootstrap
- Uninstall of `aliases` is refused; the deploy path (plan 47 adopts the dump's Aliases) still works
- Editing a row's label and icon in the drawer updates the grid card and the table
- Move up / Move down in the drawer follow the table order and are disabled at its ends; non-admins see the reason

## Solution
- Node: `setupTxs` deploys ChainAccess, then Aliases, then sends `Aliases.register('aliases', <aliases>, 'builtin:aliases;sha256=…', '[<access>]', <access>)` from the bootstrap admin, in the same block. `setupLayout(from, nonce)` gives the addresses and the next nonce. Every path that installs the pair (a local first install, a cloud chain's `prepareChain`, root) goes through it; no local/deployed or root branching.
- Workspace: `KEPT` gains `aliases` (uninstall refused, like `admins`); `builtin:aliases` resolves to Aliases' ABI (`BUILTIN_ABIS`).
- App: the kind `{ id: 'aliases', name: 'Aliases', type: 'Registry', single: true, alias: 'aliases', View: AliasesView }`, never in Available (a built-in with no `install`). Its view is a table in `byPosition` order: Icon (`iconOf`), Name (`labelOf`), Alias, Kind (the kind's name, else `Other`), Address, Position (else `—`). A row opens a drawer (URL `sel`: the alias) titled with the label: Label (max 40) and Icon (`Kind’s icon`, storing none, then the type icons) with Save; Move up / Move down (`ws.move` with `among` = the table's names, disabled at its ends); Open (a link to the contract's app, `place()`); Uninstall (hidden for kept names, with the gear's confirm). Admin-only actions show plan 44's disabled-with-reason; on an Aliases without `metas()` the meta fields and arrows are hidden. The label and icon fields are shared with the gear's Rename, icon & position dialog (`MetaFields`). App views now also get `admin`, `denied`, `meta` and `market`.
- Bootstrap changed, so a fresh local deploy (`make clear-local`, `make dev-services`).

Approaches:
- A. Self-register at bootstrap (chosen by Aaron): uniform, Aliases is just another listed contract.
- B. An app-side card for the chain's inventory: no contract change and works on old chains, but a special case.

## Decision
Self-register at bootstrap (approach A). Claude's calls:
- The recipe has a hash (`builtin:aliases;sha256=…`), like every built-in: `parseRecipe` requires it.
- One `setupLayout(from, nonce)` gives the bootstrap's addresses (ChainAccess, Aliases) and the next nonce, so callers don't count the three txs themselves.
- Moving works within the table (every contract in display order), not the grid: the drawer's arrows pass the table's names as `among`.
- The drawer's `sel` is the alias, not the address: aliases are unique and lowercase, while two aliases may name one address.

## Consequences
- Chains made before plan 51 keep working without the Aliases card (their Aliases isn't listed).
- Kind names show for built-ins and, with the market index loaded, market kinds; anything else is `Other`.
- Design `docs/superpowers/specs/2026-12-01-aliases-app-design.md`, plan `docs/superpowers/plans/2026-12-01-plan51-aliases-app.md`.
- approver: Aaron, for the design and approach A. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0048
title: "Contract look and order: drag to reorder, pin to the nav, any Lucide icon with colour and fill"
status: accepted
date: 2026-12-01
tags: app, workspace, contracts
decision: contract-look
---

## Goal
Reorder contracts by dragging in the Aliases table, pin chosen contracts to the left nav, give each a much wider choice of icon with a colour and fill, and make the table's names links to the contracts.

## Hypothesis
If the look and the pin are more keys in plan 42's Aliases meta, and the order is one renumbering write, then all of it ships without a contract change or a fresh deploy, and one icon component keeps every place a contract shows consistent.

## People
- Aaron, on the Aliases app: "drag handles to reorder contracts", "a toggle to 'show in nav bar'", "a lot more filterable icons, and a choice of color / fill style", and "the entries in the table should be links to the actual contracts". Approved the design ("yes", Lucide included).

## Criteria
- `reorder` with the same order writes nothing; moving one name to the front shifts the others and keeps unlisted names after
- An unknown or removed Lucide name shows the kind's icon, never a blank
- A drop on itself or outside the table changes nothing; a drop updates the grid order too
- Pinning shows the contract in the nav for that chain only; unpinning removes it; uninstalling a pinned contract removes it

## Solution
- Workspace: `Meta` gains `color?`, `style?: 'tinted' | 'solid' | 'outline'` and `nav?: boolean` (unknown keys still kept). `reorder(id, names)`: `names` first, then the rest in their current order, every contract its index as position, only changed positions written, in one block, as the chain admin (`move`'s path).
- App: `ContractIcon({ meta, kind, size })` draws every contract icon (grid card, app title, Aliases table and drawer, nav pins). `icon` is a type id or `lucide:<kebab-name>`; colours are the app's tints (indigo, blue, green, amber, red, pink, teal, grey); fill tinted (default), solid or outline; anything unknown falls back to the kind's. `MetaFields` (shared by the gear dialog and the Aliases drawer) adds `Search icons` with a results grid, `Colour` and `Fill`; the drawer adds `Show in nav bar`. A Save keeps stored values the app doesn't know; they are checked only when drawn.
- The Aliases table: a ⋮⋮ handle per row (`Drag to reorder`; the chain admin, on an Aliases with `metas()`). Dropping on another row moves it there (`moved(xs, from, to)`, a pure function) and calls `ws.reorder` with the table's new order, then re-reads, so the grid follows. The Name cell links to the contract's app (`place()`); the rest of the row opens the drawer.
- Nav: under Contracts, the selected chain's contracts with `nav: true`, in display order, each its `ContractIcon` and label, linking to its app (`navPins`).
- The Lucide set (`lucide`, ISC) is its own chunk. A failed load is not cached: the icon shows the kind's, the picker says `Couldn't load icons.`, and the next focus of `Search icons` retries.

Approaches:
- A. Lucide, loaded on demand (chosen with Aaron's approval of the design): thousands of searchable icons, no cost until used.
- B. A hand-picked set of extra paths in the app: small, but far fewer icons and no real search.

## Decision
Lucide on demand, meta keys in Aliases, one `reorder` write (approach A). Claude's calls:
- Lucide names come from its export names (PascalCase, aliases included) turned to kebab case; for names with digits this can differ from Lucide's file names (`arrow-down-01`, not `arrow-down-0-1`), but it round-trips within the app.
- The set is loaded on demand: by the picker when `Search icons` is focused, and by `ContractIcon` only for a contract that uses a Lucide icon.
- Drag uses native HTML5 drag and drop, no library; the handle carries the row index under an app-specific type, so text or files dragged in are ignored. Keyboard users keep the drawer's Move up / Move down.
- Pins are per chain (stored in that chain's Aliases meta), not per device.

## Consequences
- No contract change and no fresh deploy; chains without `metas()` offer none of this (no handles, no drawer fields, no pins).
- Pins show once the selected chain's contracts have been read (the Contracts view reads them); until then the nav shows none.
- A reorder of many contracts sends one `setMeta` per changed position in one submit (the router's cap, as `move`).
- Design `docs/superpowers/specs/2026-12-01-contract-look-design.md`, plan `docs/superpowers/plans/2026-12-01-plan52-contract-look.md`.
- approver: Aaron, for the design and Lucide. The calls listed as Claude's above are Claude's, not approved by Aaron.

---
id: ADR-0049
title: "One current key: the workspace and app sign through a SigningSession that delegates to a wallet"
status: accepted
date: 2026-12-01
tags: signer, wallets, workspace, app
decision: signing-session
---

## Goal
Retire "You" (the `me` address plus the KeyVault) as the app's signing identity. One **current key**, any key in any wallet, signs every transaction, signed read and Action the workspace makes, through one mechanism that welive.here can also use with only `@mychain/signer`.

## Hypothesis
If a `SigningSession` wraps a wallet grant as a viem `LocalAccount`, and the `mychain-wallet/1` protocol signs transactions and the worker's request auth as well as Actions, then This browser is a wallet like any other, the workspace needs no key store, and switching keys is choosing another session.

## People
- Aaron: the "You" concept is a dead design, superseded by the admin key group; "There's just a 'choose current key'. This should be a simple mechanism, perhaps a `SigningSession { signer }` … `get session()`." Approved the design ("yes, write it up and build it").
- Rulings during the build: sessions revoke the grants they drop; `chain: '*'` also covers POST /chains (wallet mode only); choosing This browser's key is the consent for its `'*'` grant (no second confirm), while popup wallets confirm `'*'` on their own screen; every mychain chain shares chainId 31337, so a narrow transaction grant isn't bound to one chain (recorded as R101).

## Criteria
- A narrow grant refuses a transaction to another contract, a deploy, another selector, and a request for another chain
- A popup wallet signs a transaction and a request over postMessage; a closed popup rejects `unavailable`
- Switching the current key mid-session: the next send and read use the new key; the Workspace isn't reopened; with no session (a locked This browser key, Lock) every read and action stops with `SignInNeeded` until Sign in
- A key in a second wallet as the current key creates, deploys and installs on a chain

## Solution
- `@mychain/signer`: `Payload` gains `transaction` and `request` kinds; `Scope` may be chain-wide (`contract: '*'`, `chain: '*'`, `deploy`; wallet mode only). `createSessions(wallets)` → `{ current, choose(wallet, request), clear, onChange }`; a `SigningSession { key, wallet, grant, account }`'s account signs every kind through `grant.signer()`. `chainClient(url, account)` with the worker's request auth moved in from `@evmb/node`, which re-exports it.
- Wallets (`wallet-local`, `wallet-window` both ends, the Simple wallet) sign the new kinds within their existing decide/confirm policy.
- Workspace: `Workspace.open({ …, sessions })` replaces `me` and `keys`. Every send, signed read and signature reads `sessions.current()` at its use (none: `SignInNeeded`), on every chain alike (local, deployed, root; no branching on either). The worker client delegates each signature to whichever session is current, so root's kept copy and a live follow survive a switch; `onChange` listeners are told on a switch. `createChain` is always sent by the current key; a governor that isn't the current key signs its entry through its wallet as before. A session's account knows no public key: `createChain` recovers it from the first setup tx the key signed; `setupChain` registers the key with none (`0x`).
- App: a `currentKey` helper over `createSessions(appWallets)`. The profile menu's **Current key** lists keys from every wallet (a popup wallet's after `Keys in <wallet>…`, primed in the click); choosing asks for one chain-wide grant (`CURRENT_SCOPE`), unlocking This browser's key first. Sign in chooses the current key again. Lock clears the session; an idle lock clears a This browser session. The Workspace opens once; the app's views are keyed by the current key, so a switch starts them afresh. New chain's Governed by defaults to the current key. "You" as the signing identity is renamed "current key" in the app and docs.

Approaches:
- A. One SigningSession that delegates to a wallet, protocol extended (chosen with Aaron's approval of the design): one path for every key.
- B. Sessions only for This browser; other wallets via signed Actions: no protocol change, but two paths, and welive.here would still need a key of its own.

## Decision
Approach A. Claude's calls:
- The package keeps its name `@mychain/signer`.
- `'*'` scopes only through a wallet's own decision, never silently from a site; This browser's is the user's choice of key.
- The current key's grant is chain-wide on chainId 31337 (`chain: '*'`, `contract: '*'`, `deploy: true`), because the workspace deploys, installs and creates chains as that key.
- The app remounts its views on a switch of key (keyed by wallet and key) instead of re-keying each cache: no read for the old key can land on the new key's page. Dialogs and drawers open at a switch are closed.
- On load, an open This browser key becomes current at once; a locked one, or a popup wallet's (whose popup can open only in a click), waits for Sign in.
- Local chains now need the current key to read (they read as it), as cloud chains do.
- The address-book self contact keeps the name "You": it is a person in Contacts, not the signing identity.

## Consequences
- One signing path for every key; the workspace no longer imports `@evmb/keys`.
- A chain-wide grant on chainId 31337 signs a transaction for any mychain chain, and even a narrow transaction grant isn't bound to one chain (R101, with R56).
- A Key entry made by `setupChain` has no public key; `createChain`'s has one.
- Request auth (final review ruling): the `request` payload may carry its `body`, which the wallet hashes against `bodySha256`. A narrow grant (`contract` not `'*'`) signs only `GET /chains/<chain>/nonce`, `POST /chains/<chain>/submit` and `POST /chains/<chain>/call` whose body's `to` is its contract, and needs the body; a `'*'` grant reads everything its key can (R101). The seam: `signRequest(account, …)` calls `account.signAuth({ …fields, body })` when the account has it (a session's account does), else `signMessage`; `chainClient`, `workerRequest` and `NodeClient` all sign through `signRequest`, so they send the body unchanged.
- A current session whose wallet refuses `unavailable`, `revoked` or `not-found` is cleared (Sign in shows); a window wallet's grant lives in the popup that made it, so once that closes its signer rejects `unavailable` without reopening (no `window.open` outside a click).
- Switching keys closes open dialogs and drawers; navigation (in the URL) stays.
- Design `docs/superpowers/specs/2026-12-01-signing-session-design.md`, plan `docs/superpowers/plans/2026-12-01-plan53-signing-session.md`.
- approver: Aaron, for the design and approach A, and for the rulings listed under People. The calls listed as Claude's above are Claude's, not approved by Aaron.
