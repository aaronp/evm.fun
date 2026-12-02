---
register: evm-benchmarks risks
as_at: 2026-11-19
---

## R01 · webevm lacks a feature we rely on
- impact: 4
- likelihood: 1
- target: 2x2
- appetite: 6
- category: Technology
- driver: Claude
- approver: Aaron
- related: O01

webevm is young (v0.9.x, single maintainer). Trusted sender mode, manual mining or the revm engine may be missing, buggy or slow, or change between releases.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Spike t-01 confirms features before building on them | Detective | Strong |
| Pin the webevm version | Preventive | Strong |
| Fall back to @ethereumjs/vm / revm-wasm directly (both already webevm deps) | Corrective | Partial |

## R02 · A single serial executor can't reach 1k TPS
- impact: 3
- likelihood: 4
- target: 3x2
- appetite: 9
- category: Performance
- driver: Claude
- approver: Aaron

The single-threaded EVM loop may top out below 1k TPS for contract calls (especially atomic-swap).

Measured by approach 02 (2026-11-19, n=10000, webevm@0.9.1 default engine, M4 Pro): erc20 3.2-4.2k TPS, atomic-swap 1.35k TPS, eth-transfer 315 TPS. eth-transfer misses 1k with ~31 s per run in webevm `mine()` for 10,000 fresh recipients, consistent with a per-new-account cost in `mine()` (block 500 vs 2000 gave the same TPS), so the limit looks like the engine, not the single executor. Likelihood raised to 4: already realized for one scenario; revm (05) is the next control to measure.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| revm engine approach (05) | Corrective | Partial |
| Parallel-execution approaches (later) | Corrective | Partial |
| Report shortfall as a finding, since 1k is a target line not a gate | Corrective | Strong |

## R03 · State root hashing dominates per-block cost
- impact: 3
- likelihood: 4
- target: 3x2
- appetite: 9
- category: Performance
- driver: Claude
- approver: Aaron

Merkle trie hashing in @ethereumjs can cost more than the EVM work for simple transfers.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Separate approaches with and without state root (02 vs 03) | Detective | Strong |
| Deferred root every K blocks | Corrective | Partial |

## R04 · Benchmark numbers mislead
- impact: 5
- likelihood: 2
- target: 5x1
- appetite: 5
- category: Quality
- driver: Claude
- approver: Aaron

A high TPS number that skipped work (unverified state, hidden trade-offs, signing excluded silently) would invalidate the report.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Every run verifies final state, and failed runs report no TPS | Preventive | Strong |
| Trade-offs declared per approach and shown next to each number | Preventive | Strong |
| Signing time reported separately | Preventive | Strong |

## R05 · Results not repeatable
- impact: 3
- likelihood: 3
- target: 3x1
- appetite: 6
- category: Quality
- driver: Claude
- approver: Aaron

JIT warm-up, GC pauses and machine load make one-off runs noisy.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Warm-up run plus multiple timed runs, report median | Preventive | Partial |
| Record machine info, runtime and engine versions in each result | Detective | Strong |

## R06 · Browser playground is slow or heavy
- impact: 2
- likelihood: 4
- target: 2x2
- appetite: 8
- category: Technology
- driver: Claude
- approver: Aaron

solc-js is several MB, revm-wasm adds about 1.2 MB, and signing 10k transactions in the browser takes noticeable time. Web Worker messaging adds overhead.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Lazy-load solc-js and revm in workers | Preventive | Partial |
| Show signing as a separate untimed phase with progress, smaller default N in browser | Preventive | Partial |

## R07 · Benchmark contracts aren't representative
- impact: 2
- likelihood: 2
- target: 2x1
- appetite: 6
- category: Quality
- driver: Claude
- approver: Aaron

The OpenZeppelin MintableToken may be cheaper or costlier than real tokens (e.g. ERC-3643 with compliance hooks).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Document contract choice, and the scenario set can grow (e.g. ERC-3643 from chain-as-a-service) | Corrective | Partial |

## O01 · Real-chain comparison for free
- value: 4
- effort: 1
- realisation: 2026-12-15

The JSON-RPC approach (06) benchmarks anvil or Besu on the same signed transactions with no harness changes.

## O02 · Measure the cost of the EVM itself
- value: 3
- effort: 2
- realisation: 2027-01-31

A native (non-EVM) ERC-20 approach, labelled `evm: false`, shows how much throughput EVM compatibility costs.

## R08 · solc bundle size and load time
- impact: 2
- likelihood: 4
- target: 2x2
- appetite: 6
- category: Technology
- driver: Claude
- approver: Aaron

soljson is several MB and takes seconds to initialise, which slows first compile in the Studio.

Measured (plan 3, task 5): soljson.js 0.8.38 is 10,811,469 bytes (10.3 MiB) uncompressed, fetched only on the first Compile and evaluated inside the compiler worker. Observed in the browser smoke check: compiling works, and because the load is lazy and off the main thread the rest of the UI stays usable while it initialises.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Load solc lazily in a worker, only when the Studio compiles | Preventive | Strong |
| Show a loading state while the compiler initialises | Detective | Partial |

## R09 · revm-wasm and workers through Bun's HTML bundler
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 6
- category: Technology
- driver: Claude
- approver: Aaron

Bun's HTML bundler may not emit the wasm file or module workers with relative URLs, which breaks revm or the solc worker on a static host.

Observed (plan 3): Bun's HTML bundler did fail for this, so the playground is built with Vite. The Vite dev server's dependency pre-bundling then broke the revm-wasm URL (the wasm was resolved relative to the pre-bundled chunk); fixed with `optimizeDeps.exclude: ['revm-wasm']`. The built site, served from a sub-path, was smoke-checked by hand and works.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Browser smoke test of the built site (plan 3, task 9) | Detective | Strong |
| Copy wasm and soljson as static assets with relative URLs | Corrective | Strong |

## R10 · data loss in webevm IndexedDB persistence
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 6
- category: Technology
- driver: Claude
- approver: Aaron

webevm saves the whole chain as one IndexedDB record on every state-changing request. Large chains make each save slow, and a failed or blocked write can lose history; clearing site data loses everything.

Observed (plan 3): persistence re-serialises the whole chain on every change. That is fine at playground scale (a handful of accounts, contracts and transactions in the smoke check). Benchmark chains are in memory only and are never persisted.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Wrap storage access and fall back to memory with a visible notice | Corrective | Strong |
| Keep playground chains small; benchmark chains run without persistence | Preventive | Partial |

## R11 · Bun worker-teardown segfault in the test suite
- impact: 2
- likelihood: 4
- target: 2x1
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

`bun test` (Bun 1.3.13) panicked once in 4 runs during the plan-3 final review (82 workers spawned, 74 terminated at the time of the crash). Plan 3 raised worker churn: the suite now creates 129 workers (base 3c6dd51: 18), because the web tests build sequencer chains that each start `hardwareConcurrency - 1` verify workers. Re-runs on 2026-11-19 did not reproduce it: HEAD 0 crashes in 40 runs, base 0 in 35. An instrumented run showed all 129 workers terminated, so no test leaks a chain; the crash looks like a Bun bug when workers are terminated (not awaited) while others start.

Update during plan 6 (snapshots): the crash now reproduces in about 1 of 2 to 3 full runs, more often inside the sandbox, and once as exit 133. The earlier zero-in-40 result no longer holds, so likelihood is raised from 2 to 4.

Root cause of most of that rise, found 2026-11-19 at the end of plan 6: one snapshot test (`createFrom: storage failing…`) never disposed its source sequencer chain, leaving 11 verify workers alive at exit (found with a `Worker`-counting `--preload`; that test was the only leaker). After the fix, every suite ends with 0 live workers, and the remaining rate is about 1 crash in 5 to 6 runs (single process or split, so splitting doesn't help). That residue is Bun's.

Update during plan 8 (swap): the residual rate is now about 1 in 3 full runs (a Task 6 check at e5916ac: 3 runs, 1 segfault, 2 clean). A `Worker`-counting preload at e5916ac found no leaks, so the new tests dispose their chains and the rise is Bun's, not ours. Likelihood stays 4.

Update 2026-11-23 (plan 15): 1 of 3 full runs crashed (exit 133) on branch chain-store, the others 787/787; same rate as before; CI retries up to 3 times (6b3f3e0).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Every test disposes its chains (instrumented run: 129/129 workers terminated) | Preventive | Partial |
| Re-run on a crash; a panic with all tests passed is not a test failure. CI (pages.yml) runs `bun test || bun test`, so a deterministic failure still fails | Corrective | Partial |
| Leak check: `bun test --preload <Worker-counting script>` should report 0 live workers per file | Detective | Partial |
| Upgrade Bun when a release fixes worker teardown | Corrective | Partial |

## R12 · Google Fonts third-party fetch in the playground
- impact: 1
- likelihood: 3
- target: 1x2
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

The playground loads Inter, Space Grotesk and JetBrains Mono from Google Fonts through a `<link>` in `index.html`. Each page load sends the visitor's IP and user agent to a third party (privacy), and offline or blocked-network use gets no web fonts.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| System fallback font stacks, so the UI stays fully usable without the fetch | Corrective | Strong |
| Self-host the fonts if privacy or offline use becomes a requirement | Preventive | Partial |

## R13 · Memory and CPU with many live chains in one tab
- impact: 2
- likelihood: 3
- target: 1x3
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

Each running chain holds an engine, and sequencer chains start `hardwareConcurrency - 1` verify workers. Many chains open at once in one tab can exhaust memory or CPU and make the playground sluggish or crash the tab.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Cap: warn at 4 running chains, refuse at 8, never auto-close (ADR "Cap on running chains in one tab") | Preventive | Strong |
| The chain list never opens a chain; it only reads the height of one already running | Preventive | Strong |
| Delete a chain or reload the page to stop running chains | Corrective | Partial |

## R14 · webevm loadState does not clear the manual-mining queue
- impact: 3
- likelihood: 1
- target: 3x1
- appetite: 3
- category: Technology
- driver: Claude
- approver: Aaron
- status: closed
- closed: 2026-11-19

Restore calls webevm `loadState` on the live node. In webevm 0.9.1 `loadState` does not clear the manual-mining queue, so txs queued before a restore would be mined on top of the restored state. The pipeline cannot reach this: `restoreTo` requires `pending() === 0` and the dialog disables Restore otherwise. It is reachable through the raw request pass-through (a manual-mining chain given txs by direct JSON-RPC, then restored).

Closed 2026-11-19: moot. `loadState` also never clears accounts, code or storage created after the snapshot (it merges), so restore now disposes the node and loads the dump into a fresh one (the `setup({dump})` path). A fresh node has an empty queue, so nothing queued before a restore can survive it.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `restoreTo` refuses while `pending() > 0` (nothing saved or lost) | Preventive | Strong |
| Restore dialog polls pending and disables Restore with "Wait for N pending transactions to settle" | Preventive | Strong |
| Clear the queue ourselves or fix upstream if restore is ever exposed to raw requests | Corrective | Partial |

## R15 · Snapshot storage growth
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

Each snapshot stores a full dump (blocks, receipts, transactions, state) in IndexedDB, and "Save current state first" adds one on every restore. Measured: a 2,000-block chain is about 5.7 MB (5,665 KB), so repeated snapshots of long chains can fill browser storage quota or slow the dialogs. Heavier blocks (deploys, logs) will be larger.

The kv store drops to memory for good after any failed IndexedDB operation (the app then shows it is not persisting). Snapshot writes are the exception: they use a strict write, so a quota or IndexedDB failure on a large snapshot is shown in the dialog ("Snapshot too large to save (N KB): browser storage is full" or the error) and the rest of the app keeps persisting.

The orphan prune at startup is per tab: it knows only this tab's stored and live chains, so reloading one tab can prune the snapshots of a benchmark chain still live in another tab. That is acceptable for a single-tab playground.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The snapshots dialog shows each snapshot's size in KB and a "large" badge above 20 MB | Detective | Partial |
| Delete a snapshot from the dialog; deleting a chain deletes its snapshots | Corrective | Strong |
| Save-first is a checkbox, so it can be turned off | Preventive | Partial |
| Snapshot writes are strict: a failed write shows its error and never switches kv to memory | Corrective | Strong |
| Startup prunes snapshots whose chain is gone (unsaved benchmark chains) | Corrective | Strong |

## R16 · Allowance discovery scans all Approval logs from block 0
- impact: 2
- likelihood: 4
- target: 2x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

The Allowances card finds (owner, spender) pairs with `eth_getLogs` for the token's `Approval` event from block 0 to latest, on every open and after every transaction (it re-runs on each balance tick), then re-reads each pair with `allowance()`. The cost grows with chain history and with the number of distinct pairs, so a long-lived or busy playground chain makes the card slow.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Playground scale: chains are small, and the filter is one address and one topic | Preventive | Partial |
| Upgrade path: page the log scan, or index incrementally and cache by block (ADR approach B) when a chain gets long | Corrective | Partial |

## R17 · Swap book read grows with every offer
- impact: 2
- likelihood: 4
- target: 2x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

The Swap page reads `nextId` and then `offers(1..nextId-1)`, every offer ever made, open or not, one `eth_call` per offer, on load and after every transaction (ADR-0016, solution A). A chain with thousands of offers makes the page slow.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Playground scale: a few hundred offers load in well under a second | Preventive | Partial |
| Upgrade path: an incremental indexer keyed by block without changing Swap.sol (backlog t-67) | Corrective | Partial |

## R18 · Swap failure reports can miss earlier same-block txs and old state
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

Already taken or cancelled is decided from the Swap's `OfferTaken`/`OfferCancelled` logs ordered by block and tx index, so a same-block race names the winner; the offer's stored `taker` and `closedBlock` name the winner and narrow that log query to one block. Any other reverted take is replayed with `eth_call` at the parent block. An approve or transfer earlier in the same block is not seen, so the reason can be wrong. Playground chains also keep only the last 256 blocks of state history; for an older failure the replay falls back to `latest`, which the report says in a note.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The report states when it reconstructed at `latest` instead of the failing block | Detective | Partial |
| Bounded history window (256 blocks) keeps memory small | Preventive | Partial |
| Replay with the block's preceding txs applied, or trace the tx (backlog t-68) | Corrective | Partial |

## R19 · Swap Activity scans every block
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

Activity finds reverted takes by scanning blocks for txs to the Swap with status 0, and fetches logs from block 0, with unbounded parallel reads; it then runs one `takeReport` per reverted take to get its reason. The cost grows with chain length and with the number of failed takes.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Playground scale: chains are small | Preventive | Partial |
| Index failed attempts or use the explorer's tx index (backlog t-69) | Corrective | Partial |

## R20 · Swap "your offers" filters all offers
- impact: 1
- likelihood: 4
- target: 1x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

The page builds a maker's offers by filtering the full offer list, so it costs the same as the whole book read (R17) even for a maker with one offer. The contract records no per-maker index.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Playground scale: same bound as R17 | Preventive | Partial |
| Per-maker on-chain offer index: `makeOffer` records ids per maker (backlog t-72) | Corrective | Partial |

## R21 · Swap report status lookup scans logs from block 0
- impact: 1
- likelihood: 1
- target: 1x1
- appetite: 1
- category: Technology
- driver: Claude
- approver: Aaron
- status: closed
- closed: 2026-11-20

`take` stored the taker and fill block, but `cancel` stored no block, so the report for a take that hit a cancelled offer (and any reverted take on an open offer) found the status change by scanning logs from block 0.

Closed 2026-11-20 (t-73): `cancel` now stores `closedBlock` as `take` does, so a filled or cancelled offer's report reads one block's logs. An open offer cannot have been taken or cancelled (offers never reopen), so its report makes no log query at all.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `take` and `cancel` store `closedBlock`; the report queries that one block | Preventive | Strong |
| No log query for an offer that is still open | Preventive | Strong |

## R22 · Fee-on-transfer and rebasing tokens leave Swap escrow short
- impact: 3
- likelihood: 2
- target: 3x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

Swap escrows `giveAmt` with `transferFrom` and pays out the same nominal amount. A fee-on-transfer or rebasing token delivers less than it records, so the escrow can be short and a take or cancel can revert or pay out of other offers' funds.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Scope: playground tokens are the plain OpenZeppelin ERC-20s the app launches; offers hold ERC-20s only (ADR-0016) | Preventive | Partial |
| Measure the balance delta on deposit, or refuse such tokens (backlog t-74) | Corrective | Partial |

## R23 · Ribbon waits on a page that never offers its action
- impact: 2
- likelihood: 3
- target: 2x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0017. Next waits up to 5 s for the page to register its action or for the chain/account switch to land, then shows a generic error. A failing `selectChain` is not surfaced, so the user waits the full 5 s and sees "Couldn't switch" instead of the cause.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The 5 s timeout ends the wait with a visible error; the user can retry or Exit | Detective | Partial |
| Surface selectChain errors in the ribbon (backlog t-79) | Corrective | Partial |

## R24 · Render-time writes in the wizard hooks may misbehave under concurrent rendering
- impact: 2
- likelihood: 2
- target: 2x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0017. `useWizardField` and `useWizardAction` register with the ribbon while rendering. React may render without committing, so a registration can come from a render that never lands. The app does not use concurrent features today, so it works.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| No concurrent features (transitions, Suspense) around wizard pages today | Preventive | Partial |
| Move registration into effects or useSyncExternalStore (backlog t-79) | Corrective | Partial |

## R25 · No DOM test harness for the ribbon
- impact: 3
- likelihood: 3
- target: 3x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0017. Ribbon effects, Next's switch wait and field refill have no automated test: the runner and the render output are tested, but behaviour that needs a live DOM is checked only in the browser (checklist in the task 6 report).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Runner, validation and render tests cover the logic; a browser checklist covers the rest | Detective | Partial |
| Add a DOM harness (backlog t-80) | Corrective | Partial |

## R26 · Order-book trades() reads the whole log from the deploy block
- impact: 3
- likelihood: 4
- target: 3x2
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. Both venues' `trades()` run a topic-filtered log query from the venue's deploy block (a fork's `fromBlock` falls back to 0). Not a block scan, but the read grows with chain history until an indexer exists. The ruling allowing it is in the ADR-0018 plan ledger.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Topic-filtered query, not a block walk; limit applied to the result | Detective | Partial |
| Index trades as they happen (backlog t-83) | Corrective | Partial |

## R27 · Off-chain book, place and Trade-page polling re-read every open order and maker
- impact: 3
- likelihood: 4
- target: 3x2
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. `book()` and `place` read every open order on a side and each maker's balance and allowance live (O(orders + makers) calls); the Trade page also re-reads My orders and balances every tick. Fine for a playground book, slow for a large one.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Reads are live on purpose so the book never shows liquidity the chain won't honour | Preventive | Strong |
| Batch the reads, cache per block, and poll less (backlog t-83) | Corrective | Partial |

## R28 · On-chain book lists grow with dead ids
- impact: 3
- likelihood: 3
- target: 3x2
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. Cancelled ids stay in their level's queue (a cancel-spam attack at one price level makes every take skip them), emptied levels keep their ids, the hint walk is unbounded when the hint is bad, and `ordersOf` is unbounded. Gas grows with that history.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Dead ids are skipped per take; a good hint makes insert O(1); `maxLevels` caps the levels crossed | Preventive | Partial |
| Compact queues on take and bound the walk and `ordersOf` (backlog t-82) | Corrective | Partial |

## R29 · Push payments let a blacklisting or hook token block a price level
- impact: 3
- likelihood: 2
- target: 3x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. `OrderBook` pays each maker from the taker's wallet in the taking transaction. A token that blacklists the maker or runs a hook that reverts makes every take across that order revert, blocking the level until the maker cancels.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Scope: playground tokens are plain OpenZeppelin ERC-20s | Preventive | Partial |
| Skip a failing maker or move to pull payments (backlog t-82) | Corrective | Partial |

## R30 · idbStore is tested only against fake-indexeddb
- impact: 3
- likelihood: 3
- target: 3x2
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. The shared conformance suite runs `idbStore` on `fake-indexeddb`; no test runs it in a real browser. Known gaps: rows with undefined/NaN index keys are dropped (memory indexes them), the version is fixed at 1, and there is no `onblocked`/`versionchange` handling.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| One conformance suite for both stores; browser checklist in the task 11 report | Detective | Partial |
| Run the suite in a real browser and handle upgrades (backlog t-85) | Corrective | Partial |

## R31 · Off-chain orders: EOA signatures only, no per-maker nonce invalidation
- impact: 3
- likelihood: 2
- target: 3x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. `Settlement.sol` verifies ECDSA signatures only (no ERC-1271 contract wallets) and a maker can cancel one order at a time but cannot invalidate all of them at once (no nonce floor).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Playground scope: accounts are EOAs; noted in the contract NatSpec | Preventive | Partial |
| ERC-1271 and a per-maker nonce floor (backlog t-84) | Corrective | Partial |

## R32 · Attempts journal can miss a hash or keep a pending row
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. A broadcast transaction whose `wait` throws is journalled as an error without a hash, though it may land unseen; a closed tab leaves `pending` rows. Neither shows correctly as a failed or filled order.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The journal row is written before sending, so the attempt is never lost | Detective | Partial |
| Record the hash at broadcast and reconcile pending rows on open (backlog t-84) | Corrective | Partial |

## R33 · Off-chain resting orders lose coverage when a settle spends the allowance
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. An off-chain order stays signed after the maker's allowance is spent by another settle; it silently becomes `unfunded` and leaves the book. The form's need includes the maker's other open orders (`Venue.committed`), but nothing re-approves later.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The book and matching use the same live coverage, so no unhonourable liquidity shows | Preventive | Strong |
| Warn the maker in My orders and offer Approve more (backlog t-84) | Corrective | Partial |

## R34 · Off-chain book can rest crossed after a maker is re-funded
- impact: 2
- likelihood: 2
- target: 2x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. Matching skips unfunded orders and fills whose quote rounds to 0, so a limit order priced through such an ask (or bid) rests beyond it; once that maker is re-funded both are live and the best bid ≥ the best ask. The book stays crossed until the next crossing taker clears it; orders are never refused for it.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The Trade header and book show "crossed" instead of a spread; the depth chart centres on the midpoint of the two bests | Detective | Effective |
| The next taker crossing either best matches the crossed orders at the makers' prices | Corrective | Partial |

## R35 · Snapshot restore does not roll back the order-book store
- impact: 2
- likelihood: 2
- target: 2x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0018. A restore keeps the chain's UUID scope, so the order-book store (attempts journal, signed off-chain orders) keyed by `[chainId, venueAddress, …]` is not rolled back with the chain: failed attempts from after the snapshot stay listed, and off-chain orders signed after it stay valid if Settlement is redeployed at the same address.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Store keys include the venue address, so a redeploy at a new address never mixes | Preventive | Partial |
| Scope the store by snapshot generation, or clear it on restore | Corrective | Partial |

## R36 · Pool activity reads every event since deploy
- impact: 3
- likelihood: 3
- target: 3x2
- appetite: 3
- category: Performance
- driver: Claude
- approver: Aaron

ADR-0019. `activity` calls eth_getLogs from the pool's deploy block on every refresh, so cost grows with the chain (O(chain)).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Reads are limited to the pool's own address and three topics | Preventive | Partial |
| Bounded window or incremental/indexed read (backlog t-87) | Corrective | Partial |

## R37 · No factory: pools are found via contract records
- impact: 2
- likelihood: 2
- target: 2x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0019. Without a factory a pool is discovered only through this app's contract records plus on-chain `base()`/`quote()` reads; a pool deployed elsewhere is invisible and duplicates are refused only for known records.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| findPool reads base/quote on chain, either order; deploy refuses an existing pair | Preventive | Partial |
| Registry or factory contract (backlog t-88) | Corrective | Partial |

## R38 · Price skew at dust reserves
- impact: 2
- likelihood: 2
- target: 2x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0019. A pool with tiny reserves can be pushed to an arbitrary price by a small trade or first deposit; later depositors adding at the skewed ratio lose value.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| minShares on add protects depositors; first deposit locks 1,000 raw units | Preventive | Partial |
| Warn or refuse adds below a minimum liquidity (backlog t-88) | Corrective | Partial |

## R39 · Theoretical uint256 overflow in products for enormous supplies
- impact: 1
- likelihood: 1
- target: 1x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0019. Swap and add multiply reserves by amounts and 10000 before dividing; with supplies near 2^256 / 1e4 the product overflows and the call reverts. Unreachable with playground tokens.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Solidity 0.8 checked arithmetic reverts instead of wrapping | Preventive | Effective |
| Use mulDiv (full-precision) in the contract (backlog t-89) | Corrective | Strong |

## R40 · Fee-on-transfer and rebasing tokens unsupported
- impact: 2
- likelihood: 1
- target: 2x1
- appetite: 3
- category: Quality
- driver: Claude
- approver: Aaron

ADR-0019. The pool tracks reserves in storage and assumes it receives exactly what is pulled; a token that skims on transfer or rebases makes storage and balances diverge and breaks the quote.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Documented limit; the playground's tokens are plain ERC-20 | Preventive | Partial |
| Measure the received balance per pull, or reject such tokens (backlog t-89) | Corrective | Partial |

## Example design risk
- impact: 5
- likelihood: 3
- stars: 3
- category: some-category-tag
- slugs: some-slug
- inherent: 3x3
- target: 4x4
- confidence: 3
- appetite: 25
- driver: who's owning this
- approver: who approves this risk
- contributors: who's involved; another person
- informed: who's informed

design risk decision

### Clarification
25 is the max 'appetite' for this risk.
We gave it 3/5 stars in confidence.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Some Control - how we mitigate this risk | Preventive | Partial |
| Detective controle | Detective | Effective |

### Evidence
| Title | Description | Resources |
|---|---|---|
| Risk Evidence | anything we've observed | some resource |

## R41 · A sender that can't pay gas×fee+value stops an approach-02 executor for good
- impact: 3
- likelihood: 3
- target: 3x1
- appetite: 3
- category: Technology
- driver: Claude
- approver: Aaron

On an approach-02-seq-memory (sequencer) chain, a tx whose sender can't afford gas × fee + value makes webevm's `mine()` throw, and approach-02 treats that as fatal: the executor stops permanently. The web app's `signAndSend` refuses such a send up front, but only reads the latest balance and ignores the sender's pending txs, so concurrent sends from one account can each pass and together overspend. Non-web clients (raw JSON-RPC, scripts) are not covered at all.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `signAndSend` balance pre-check in the web app | Preventive | Partial |
| Reject at admission in approach-02, counting pending txs (backlog t-91) | Preventive | Partial |

## R42 · A workspace file contains every account private key
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A saved workspace file holds each account's private key unencrypted, so a shared or leaked file hands over those accounts. They are playground keys, but a user may reuse a real one. (ADR-0020)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Notice on first Save and the web README warning: playground keys only | Preventive | Partial |

## R43 · No total size cap on workspace files
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Performance
- driver: Claude
- approver: Aaron

Files grow with snapshots and chain history; Save and Open hold the whole file in memory and nothing limits its size, so a very large workspace can be slow or fail to save or open in the browser. Strings in a file are not length-bounded either. (ADR-0020)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Failed Open restores the previous workspace | Corrective | Partial |
| Chains handled one at a time | Preventive | Partial |

## R44 · Open replaces the whole workspace
- impact: 4
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Open clears every account, chain, record and walkthrough before loading the file; opening the wrong file, or a failure the restore cannot undo, loses work. (ADR-0020)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Confirm with Save first, all-or-nothing Open with in-memory backup restored on failure, and a download of the previous workspace (automatic when the restore fails; Close then asks to confirm) | Corrective | Effective |

## R45 · A chain whose removal fails may leave orphaned persisted state
- impact: 2
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

If removing a chain fails during New or Open, its host-persisted state can remain in the browser, unused. The chain is closed so it does not block the restore. (ADR-0020)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Chain closed when its remove fails; kv.clear() removes other orphan records | Corrective | Partial |

## R46 · Save and Open briefly run LIVE_MAX + 1 engines
- impact: 2
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Performance
- driver: Claude
- approver: Aaron

With 8 live chains, Save opens one extra dump-only engine at a time, so memory briefly holds 9 engines (closed straight after). (ADR-0020)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| One transient chain at a time, closed right after; normal opens keep the cap | Preventive | Partial |

## R47 · The maker's swap secret is stored in the browser and in saved files
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Until the maker claims, the secret sits in the browser's key-value store and in workspace files (`secrets`); anyone with the file or browser profile can claim the taker's lock first. (ADR-0021)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Shown only to the maker, never in URLs or reports before the claim; the workspace file already warns it holds keys; playground chains only | Preventive | Partial |

## R48 · locksFor scans Locked logs from the deploy block
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Performance
- driver: Claude
- approver: Aaron

Finding locks reads every `Locked` log since the HashLock's deploy block, so each page load grows with the number of locks on the chain. (ADR-0021)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Filtered by indexed sender/recipient and hash; card t-93 for an index or bounded window | Corrective | Partial |

## R49 · Blocks are only a proxy for time across chains
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

Two chains share no clock, so the safety margin (10 blocks) and the report's `unsafe` verdict compare block counts, not time; a chain advanced unevenly can misflag or miss an unsafe swap. (ADR-0021)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Warning with explicit Lock anyway; report passes A's head at the answer when known and says it is a proxy | Detective | Partial |

## R50 · Older HashLocks on chain A are not searched after a redeploy
- impact: 2
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

The page reads only the newest HashLock on chain A, so an opening lock on an earlier HashLock is not found after a redeploy and its funds can only be refunded by a direct call. (ADR-0021)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Documented limit; the contract itself still allows refund; card t-94 | Corrective | Partial |

## R51 · The chain-store diff compares the whole state every block
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

`diffState` compares the full state dump before and after each block, so per-block CPU and memory are O(state), not O(touched keys). The 10,000-block soak's state is small (a few hundred rows), so it stays flat; a chain with a few MB of state would slow every block. (ADR-0022)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `ponytail:` marker in `diffState`; switch to a touched-keys diff when state grows past a few MB | Corrective | Partial |
| `make soak-node` fails if commit time grows more than 2x or memory reaches 128 MB; commit-time flatness covers the SQL write only, the diff compute is the O(state) part this risk tracks | Detective | Partial |

## R52 · Deploy codes can be guessed
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A code the admin types (e.g. `my-first-friend`) can be guessed within its TTL, and a guessed code lets a stranger create a chain on the worker (cost and storage on Aaron's account). The per-IP limit slows guessing but IPs can be rotated. (ADR-0023)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Generated 4-word codes by default; short TTL and single use by default | Preventive | Partial |
| 10 failed redeems per IP per 10 minutes then `429`; redeems are recorded on the root chain | Detective | Partial |

## R53 · A deploy code is spent when chain creation fails after the redeem
- impact: 2
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Quality
- driver: Claude
- approver: Aaron

The worker redeems the code on the root chain before the new chain's Durable Object is created. If the creation then fails, the code is already used and the friend must ask for another. (ADR-0023)

Note (2026-11-25): closed for the new redeem form of `POST /chains` (ADR-0026): the grant stays on root after a failed create and the app resends without `redeem`, so the use is spent once. The `claim` form (evm.fun) is unchanged and still open.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Stateless set-up checks run before the redeem, so a malformed upload never spends a code; the admin can issue another | Preventive | Partial |
| Upload capped at 8 MiB (`413` before auth; evm.fun refuses a larger chain before using a code), so a big chain can't exhaust the DO or the RPC hop after the redeem | Preventive | Partial |
| A failed create after the redeem is recorded (`codes` shows `failed: <error>`), so the admin sees why the use is gone; evm.fun says the code may have been used | Detective | Partial |
| A server fault while mining the set-up block answers 503, which reads as "retry", but the code is already spent and a retry gets 403; plan 21's create UI must say so | Detective | None yet |

## R54 · The root admin key sits on Aaron's machine
- impact: 4
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

`.env.live` holds `ROOT_ADMIN_KEY` in plain text and evm.fun keeps the imported key in the browser's storage. Anyone with either can issue deploy codes and act as the root admin. The imported key lives in `localStorage` on the evm.fun origin, which until the move to mychain.dev is `aaronp.github.io`, shared with every other GitHub Pages site under that account. Recovery: redeploying with a new `ROOT_ADMIN` does not help (the root chain's on-chain admin is unchanged and a second root create is refused with `409`); a leaked key is replaced by `setAdmin(<new address>)` sent from the old key, then `make deploy` with the new key in `.env.live` (the worker's `ROOT_ADMIN` gates `codes`), and a lost key only by wiping the root Durable Object (losing every issued code and its record) and redeploying. (ADR-0023)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `.env.*` git-ignored (mode 600 when generated); only the address goes to the worker; `deploy.ts` keeps the key out of wrangler's environment | Preventive | Partial |

## R55 · A reader can take a multi-use writer code from the chain
- impact: 3
- likelihood: 2
- target: 1x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A join's claim tx carries the plaintext code into a block, and every member can read blocks (`GET /blocks`). While a writer code has uses left, any reader who sees an earlier claim can redeem it and become a writer. (plan 17)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Invites are single use by default | Preventive | Partial |
| The admin can cancel an unused code (`revokeInvite`) and remove a writer | Corrective | Partial |
| evm.fun defaults an invite to reader with one use, and warns on a writer code with more than one use (plan 18) | Preventive | Partial |

## R56 · A signed tx can be replayed on another chain
- impact: 3
- likelihood: 2
- target: 1x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Every chain uses chainId 31337, so a tx an admin signs on one chain is valid on any other chain where the same key has the same nonce and the target contract sits at the same address (e.g. two chains the same key deployed with the same set-up nonces). Someone who can read one chain could submit the admin's tx to the other. (plan 17)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Submitting needs the signer to be a writer on the target chain, and both chains' state must line up (nonce and contract address) | Preventive | Partial |
| A per-chain chainId (later) makes the signatures chain-specific | Preventive | Full |

## R57 · Device polling and state downloads cost more than expected
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Performance
- driver: Claude
- approver: Aaron

Each signed `GET /blocks` writes a request nonce and runs EVM `canRead` (plus a membership check) in the chain's Durable Object, so many devices polling often add up; live followers (plan 23) fetch only per new block. `GET /state` returns the whole state with no size cap. The signed subscribe URL is single-use (nonce) and expires with the 300 s skew window. (plan 17)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| evm.fun followers poll every 5 (default), 15 or 60 s, or only on Sync now (Manual); polling pauses while the tab is hidden and backs off after failures (plan 18); replaced by Live (below) | Preventive | Partial |
| Live followers: no idle polls; a GET /blocks only per new block (plan 23) | Preventive | Partial |
| Cursor writes at most once a minute when idle; pages capped at 100 blocks | Preventive | Partial |
| Cap or stream `state` (later) | Preventive | Partial |

## R58 · A single join link leaks
- impact: 3
- likelihood: 2
- target: 1x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A join link made with "Create a single join link" carries the invite code, so anyone who gets the link (chat history, a shared screen, a photographed QR code) can join as the invited role until the code is used up or expires. (plan 19)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Off by default, with a warning naming the role beside the checkbox | Preventive | Partial |
| The code is in the link's fragment (after `#`), so it never reaches a server or its logs | Preventive | Partial |
| Invites default to reader with one use, and have an expiry (5 min, 1 h or 1 day) | Preventive | Partial |
| The Join form removes the code from the address bar and the back/forward entry once read (the browser's global history, address-bar autocomplete, synced history and the app that delivered the link may still hold the coded URL); opening a link never joins | Preventive | Partial |
| The admin can revoke an unused code and remove a member | Corrective | Partial |

## R59 · Pending txs live only on the device until synced
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

A write made offline is stored only in the device's `FollowerStore` until a sync sends it. Clearing the browser's data, losing the phone or reinstalling the app before then loses it, and the cloud never saw it. (plan 20, plan 21)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Each tx is stored before `send` returns, and the list is shown (`onPending`) so a user sees what is unsent | Detective | Partial |
| A failed submit or an unreachable cloud keeps the tx pending; a server fault answers 503, not a refusal | Preventive | Partial |
| A block too large to store is a 400 (the Follower's split refuses just the tx), not a 503 retried for ever; `GET /blocks` pages by size (8 MiB) so a device far behind still catches up | Preventive | Partial |
| Settled records stay until the user dismisses them | Detective | Partial |
| The web app keeps pending txs in IndexedDB (per chain), so a reload or a closed tab keeps them; clearing the browser's data still loses them | Preventive | Partial |
| One writing tab per chain (a Web Lock); a second tab follows read-only with no store and refuses sends, and takes over (with the stored records) when the first closes | Preventive | Partial |
| The app bar counts unsent txs, including those of chains that are not open ("open <chain> to send"); chains with stored pending txs open at startup | Detective | Partial |
| New, Open and Delete warn about unsent changes on followers ("N unsent changes on <chain> will be lost") | Preventive | Partial |
| Follower store writes are strict: an IndexedDB failure throws (the send is undone, a re-signed tx keeps its old record) instead of dropping to memory, where a reload would bring back a record the cloud saw re-signed and run it twice | Preventive | Partial |
| A chain deleted in the cloud (the worker's 404 "no such chain"; other 404s are retried) stops the follower: every pending tx is refused ("chain deleted in the cloud") and can be dismissed, and sends are refused | Detective | Partial |
| Browsers without the Web Locks API (e.g. Safari before 15.4) let every tab write: two tabs can take the same record key and one overwrites the other. Accepted: no control | — | None |

## R60 · A contract without version checks lets the later write win silently
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

The cloud mines txs in arrival order. A tx that is still valid after another device's write (an overwrite of a key/value, a `set` with no expected version) is confirmed, because its status and logs match what the device saw first, even if the user decided on stale data. From plan 21 every page in evm.fun can send while offline, so a stale decision is easier to make; the Pending panel shows each tx's local and cloud outcome and a changed one as conflicted. (plan 20, plan 21)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Outcomes are compared by status and logs, so a tx whose result changed shows as conflicted | Detective | Partial |
| A tx that depends on an earlier conflicted one is marked `dependsOn` | Detective | Partial |
| Contracts that need it check a version or expected value and revert on a mismatch | Preventive | Partial |

## R61 · A block hash doesn't commit to its txs or state
- impact: 3
- likelihood: 2
- target: 3x1
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

webevm hashes a block's header before executing it, so the block hash covers neither the txs nor the resulting state root. A follower that only compared hashes would accept a block with altered txs. Found in the SpacetimeDB spike (t-155); applies to the Cloudflare node too.

Note (2026-11-25): the worker accepted a dump whose block `stateRoot` had been tampered with (found writing the onboarding tests, plan 24), so its create path trusts the header too. Followers still catch it by replaying; the worker does not.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Followers replay every block and compare the state root (and per-tx outcomes) with the cloud's | Detective | Strong |
| Include a tx root and the post-state root in the header before hashing (webevm change or our own header) | Preventive | Strong |

## R62 · Onboarding codes can be guessed or brute-forced
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A typed code (`let-sue-in`) or a generated 6-digit one can be guessed within its validity, and a guess lets a stranger create a chain on the worker. A 6-digit code is also only 10^6 values: anyone who can read root can recover it from its `codeHash` in an `issue` tx in minutes. Root must stay read-closed and its readers are trusted. (ADR-0026)

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Valid for 1 hour by default (1 minute to 1 week), `uses` 1-1000; revoke at any time | Preventive | Partial |
| 10 failed redeems per IP per 10 minutes then `429`; every redeem and grant is on root | Detective | Partial |
| Root reads are closed to all but the root admin and readers it adds | Preventive | Partial |
| Vouch code: 1 use, 10 minutes | Preventive | Partial |

## R63 · Keys in the browser can be lost or exposed
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 6
- category: Security
- driver: Claude
- approver: Aaron

`@evmb/app` keeps private keys in IndexedDB, each encrypted with AES-256-GCM under a key derived (PBKDF2-SHA256, 600,000 iterations) from the secret of its own protection: a passphrase, a passkey's PRF output or, for no protection, a random secret stored beside it. A decrypted signer lives in memory while unlocked, so script on the app's origin could use it. A forgotten passphrase loses the keys for good (no recovery); a chain owned by a lost key can no longer be administered. (ADR-0026)

Plan 37 (ADR-0034): each key is now protected with a passkey, a passphrase or nothing, chosen per key. A key protected with nothing (the first-run key) is stored encrypted under a random secret kept beside it, so anything that can read this origin's storage (XSS, a browser extension, local disk) can open it; use a passphrase or passkey for keys that matter. The first-run passphrase limits below apply only to passphrase-protected keys. Opening the app doesn't prompt only while "You" is a no-protection key: with a passkey or passphrase "You", loading and signing after Lock prompt (the passkey sheet or the passphrase dialog; in Safari a passkey unlock not started by a click may fail and read as cancelled). A browser upgraded from before plan 37, whose first key is passphrase-protected, still prompts on load until its protection is changed: protection can now be changed from the key's drawer (Change ▾, plan 50, ADR-0045). A deleted passkey also reads as cancelled; its keys can't be opened, and Change ▾ can't rescue them (it needs the current unlock), so the browser's site data has to be cleared.

Known limits (plan 24):
- Two passphrase prompts at once hang the first. The startup "Read root" prompt (isIssuer) can overlap a deploy or follow prompt and stall root reads.
- A returning user is asked for the passphrase on every load, because isIssuer reads root; cancelling leaves issuer=false without a message.
- "Deployed and syncing" is shown even when follow is down.
- Two tabs opened on first run can each set a different passphrase (the first-ever passphrase is accepted as is), leaving keys under two passphrases.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Encrypted at rest (WebCrypto only), per key under its own protection; a wrong passphrase throws `Wrong passphrase` and leaves storage untouched; a passkey or no-protection key that can't be opened is a readable error, not re-asked | Preventive | Strong |
| The grant and plaintext key exist only inside a callback; Lock drops the in-memory signer | Preventive | Partial |
| Auto-lock after 15 minutes idle drops the in-memory signer | Preventive | Partial |
| Keep a copy of the key elsewhere: there is no recovery by design | Corrective | None yet |

## R64 · The shared-chains list is per browser
- impact: 2
- likelihood: 4
- target: 2x2
- appetite: 4
- category: Usability
- driver: Claude
- approver: Aaron

A chain shared with you is a record in this browser's storage, added by its id (`Open a chain…` or a `?chain=` link). Another browser or device, or cleared site data, starts with an empty "Shared with you" list, and nothing is added automatically; the grant itself lives on the chain, so re-adding the id restores it. The list is also per key: switching keys hides the other key's chains. Access is not synced across devices.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The grant is on the chain; re-add the id or open the link on any browser | Corrective | Strong |
| A chain whose access was revoked shows "Your key can’t read this chain any more." with Remove from this browser | Detective | Strong |

## R65 · A reader sees the whole chain, until removed
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 6
- category: Security
- driver: Claude
- approver: Aaron

Read access is all or nothing: a reader sees every block, tx and the full state of the chain, including data written before they were added. A reader can also keep a copy they have already synced, so removing them stops future reads but can't recall what they saw. A grant stays until the admin removes it.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The grant dialog says "Read means they can see everything on this chain." | Preventive | Partial |
| Only the admin grants; Who has access lists every member, and Remove drops every role of an address | Detective | Strong |
| Keep sensitive data on a separate chain with a smaller list | Preventive | Partial |

## R66 · contracts() boots a follower per call
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Performance
- driver: Claude
- approver: Aaron

`contracts()` boots a short-lived follower per call (ponytail; cache later). Each call downloads the chain's state, so opening Contracts on a large chain is slow and costs worker reads (see R57).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Root's contracts come from its already-open local copy | Preventive | Partial |
| Cache one follower per chain when it gets busy | Corrective | None yet |

## R67 · The first compile downloads a 10 MB compiler
- impact: 2
- likelihood: 4
- target: 2x2
- appetite: 4
- category: Performance
- driver: Claude
- approver: Aaron

Compiling a marketplace entry or a draft loads soljson (~10 MB) into a worker on first use, so the first Compile or marketplace page in a browser is slow on a cold cache. Built-ins don't compile. A contract page keeps its compile result by source sha256 in memory for that page load only (a failed compile isn't kept, and the page shows its error); nothing is cached across reloads, and the editor's Compile isn't cached.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Built-ins skip the compiler; a contract page reuses its compile result within one page load | Preventive | Partial |
| The browser caches soljson after the first load | Corrective | Partial |

## R68 · A marketplace source is untrusted code
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A marketplace URL is whoever controls it. Its `.sol` is compiled in the browser and deployed to the user's own chain; no app code from it runs, only EVM code on that chain (EVM only), but a contract can still be malicious (take funds, lock data, call other contracts). The index and source are fetched before deploy and the source is editable first (`Edit source`).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Only the marketplace URL the user pastes is fetched; the default is empty | Preventive | Partial |
| Edit source shows the Solidity before deploy | Detective | Partial |
| Practice, not enforced: try a contract on a local chain first, then deploy the chain to the cloud | Preventive | None yet |

## R69 · Recipes point at mutable URLs
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Reliability
- driver: Claude
- approver: Aaron

A `market:` recipe records the index URL, not a copy of the source. If the file moves, changes or the host goes away, the contract's page can't recompile it. A file that changed fails the sha256 check and the page says "The source has changed since this contract was deployed, so its functions can’t be shown."; a file that moved or is gone says "This contract’s source isn’t available in this browser.". Either way no functions show, and the old ABI can't be recovered. The contract itself keeps working on the chain.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| sha256 in the recipe: a changed file is detected, never a wrong ABI shown | Detective | Strong |
| Host the marketplace at pinned URLs (a commit's raw path) | Preventive | Partial |
| Store the ABI on chain beside the alias | Corrective | None yet |

## R70 · A draft-deployed contract is viewable only with its draft
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Usability
- driver: Claude
- approver: Aaron

A contract installed from a draft records `draft:<id>` and the source's sha256, but the source lives only in the browser that holds the draft. Elsewhere its page says "This contract’s source isn’t available in this browser." until the same file is published to the current marketplace (found by its sha256). Deleting the draft or clearing site data has the same effect.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The page says so instead of showing a wrong ABI | Detective | Strong |
| Publish the draft's file to the marketplace; the page then resolves it by sha256 | Corrective | Partial |

## R71 · A local chain leaves an unused ChainAccess and Aliases after cloud deploy
- impact: 2
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Reliability
- driver: Claude
- approver: Aaron
- status: closed
- closed: 2026-12-01

A local chain makes its own ChainAccess and Aliases on its first install. Cloud deploy sends that state plus a fresh pair, and the fresh pair becomes the chain's real one; the local pair stays in state, unused. A contract that stored the local ChainAccess address itself (rather than `access = 0`, "the chain's") keeps checking the unused list. Built-ins and the example don't. The sessions pointer and the key roles (`addDeployer`, writers) aren't carried over either, so deploying a local chain turns its identity and sessions off until identity is set up again (plan 47 fixes it).

Closed 2026-12-01 (plan 47, ADR-0042): deploy sends the chain as it is, with its Aliases address, and the worker serves it through that Aliases and its ChainAccess. No fresh pair is made, nothing is left unused, and `admins`, grants, sessions and identity carry over. Name copying and `Retry copying names` are gone. The playground installs the pair into a copy of its chain, and takes the worker's dump back.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Built-ins and the example use access = 0 | Preventive | Strong |
| The deployed chain keeps its own ChainAccess and Aliases (plan 47) | Preventive | Strong |

## R72 · A cloud deploy sends state, not blocks, so past events are missing
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Reliability
- driver: Claude
- approver: Aaron

Cloud deploy sends a state dump, not the local blocks. Events emitted while the chain was local aren't in the deployed chain's `events`, and an indexer reading them won't see them. Indexer tests must emit their events after deploy.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Emit events after deploy when testing an indexer | Preventive | Partial |
| The contract's state is intact; read it with its getters | Corrective | Strong |

## R73 · The app serves soljson from the web build's output
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Operability
- driver: Claude
- approver: Aaron

The app's `publicDir` is `../web/public`, generated by the web build (`packages/web/build.ts`), so `packages/web` must be built (or its statics generated) before the app can serve soljson and the OpenZeppelin sources. Without them Compile fails and marketplace pages can't recompile.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The app README says to build packages/web first | Preventive | Partial |
| Move the statics to @evmb/solc when a third consumer appears | Corrective | None yet |

## R74 · A changed key URL does not revoke access already granted
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A contact from a URL is resolved to addresses when you grant. Granting reads the keys fetched at that moment; if the URL later drops or replaces a key (a lost device), the chain still lists the old address. Nothing removes it automatically, and Who has access still lists it (by the contact's name while a contact owns the address, else a short address).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Who has access lists each address; Remove revokes it | Corrective | Partial |
| Refresh before granting to use current keys | Preventive | Partial |

## R75 · Contacts are kept only in this browser
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Operability
- driver: Claude
- approver: Aaron

Contacts and groups live in the browser's IndexedDB, per browser, not in chain state and not synced or backed up. Clearing site data or switching browser loses them; names in Who has access then fall back to short addresses. Contacts from a URL can be fetched again, but listed keys and groups cannot.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Copy my keys shares your own keys with others | Preventive | Weak |
| Key URL contacts are re-fetched on demand | Corrective | Partial |
| Back up or sync contacts when asked for | Corrective | None yet |

## R76 · A group grant can partly fail
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Reliability
- driver: Claude
- approver: Aaron

Granting a group sends one tx per address. If one send fails (a revert, a dropped connection) the rest still go, so some keys have access and others do not. The notice shows the counts and the first failure reason only, and there is no retry button.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The notice reads `Gave n keys ... n failed: reason` | Detective | Partial |
| Grant again: keys that already have it are skipped | Corrective | Strong |

## R77 · An API exposes what its editors map to its callers
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

An API's callers read the target through whatever routes its editors map, as themselves, without chain read access. An editor can widen what is exposed (any view function of the target) beyond what chain readers were meant to see, and the admin chooses callers by address.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Only the admin changes callers; editors only change routes | Preventive | Partial |
| Who can edit and Who can call list every role by name | Detective | Partial |
| Routes show the exact URLs and functions exposed | Detective | Partial |

## R78 · A custom IHttpApi decides its own canCall
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Any contract with `target`, `routes` and `canCall` answers the API route. Its `canCall` may allow everyone or be wrong, and the worker trusts it; Add API and Deploy › HTTP API create only the built-in HttpApi; a drafted contract can implement IHttpApi too, and the app doesn't list it as an API.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Add API and Deploy › HTTP API create only the built-in HttpApi; a drafted IHttpApi isn't listed as an API | Preventive | Partial |
| The worker still runs the read as the signer, view only | Preventive | Strong |

## R79 · Heavy views run on every request
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Performance
- driver: Claude
- approver: Aaron

Each API request runs its view on the head state with no cache, so an expensive view (long loops, large arrays) costs the chain node's CPU every time, and a caller can repeat it. Each read is bounded by webevm's 30M-gas read budget and runs on the chain's node queue, so it delays writes while it runs; only the signed-request rules limit how often.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Reads are eth_call only, never mined | Preventive | Partial |
| Signed requests with single-use nonces | Preventive | Weak |
| Cache or rate-limit per API when asked for | Corrective | None yet |

## R80 · Editors need chain Write to save routes
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Operability
- driver: Claude
- approver: Aaron

setRoutes is a transaction, so an editor without Write access on the chain can't save routes even though HttpApi lists them as an editor. The app refuses nothing up front; the send fails with the chain's refusal.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Grant the editor Write in Who has access | Corrective | Strong |
| Routes are validated before signing | Preventive | Partial |

## R81 · API names can be probed
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

The API route answers `no such API`, `<name> isn't an API` and `not a caller of <name>` differently, so any signed caller (even one with no chain access) can learn which API names exist on a chain by trying names.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| A signed request is needed (a key) | Preventive | Weak |
| Names are not secrets; use hard-to-guess names when it matters | Preventive | Weak |

## R82 · The session gate decodes txs, so a bug there opens the chain
- impact: 5
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

A non-member's submit is checked tx by tx (target and creation) in the worker. A bug in that decode, or a tx shape it doesn't see, lets a session key write where it wasn't granted. A resend of a tx the key already holds and EIP-7702 txs were such gaps and are now gated.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Tests: ungranted target, creation, read-only grant, expired, revoked, chain-write off, mixed submit, member unaffected | Preventive | Strong |
| Reads stay members-only; a session never widens them | Preventive | Partial |

## R83 · Session expiry is the worker's clock, not chain time
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Operability
- driver: Claude
- approver: Aaron

`canCall` is asked with the worker's `now()`, so the chain's own history can't show when a session stopped working, and a worker with a wrong clock lets one live too long or die early.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Expiry checked against the request time, not the head block | Preventive | Partial |
| Revoke ends a session at once | Corrective | Strong |

## R84 · siteHash is guessable
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

`siteHash = keccak256(abi.encode(origin, key))` hides the site only from casual reading: origins are guessable, so anyone who can read the Session contract can test a candidate site.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The Sessions card matches origins the browser has approved | Detective | Partial |
| Per-site keys, so a hash binds one key | Preventive | Weak |

## R85 · Popups are blocked unless opened from a click
- impact: 2
- likelihood: 4
- target: 2x2
- appetite: 4
- category: Operability
- driver: Claude
- approver: Aaron

A site that opens the approval page outside a click gets no window, so the user sees nothing. welive.here opens it from the Connect click.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Open the approval page from a click | Preventive | Strong |

## R86 · A session key that is also a member is just a member
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Membership wins: a key that is a chain writer can write anywhere, whatever its session says, and a revoke doesn't remove it.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The approval page warns when the key is already a member | Detective | Partial |
| Remove the key's chain role in Who has access | Corrective | Strong |

## R87 · The worker's CORS list excludes real external sites
- impact: 3
- likelihood: 4
- target: 2x2
- appetite: 4
- category: Operability
- driver: Claude
- approver: Aaron

`ORIGINS` in `router.ts` allows only mychain.dev, aaronp.github.io and localhost, so a real site such as welive.here can't call the worker yet; only the local test page on localhost works.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Extend ORIGINS before a real site connects (it is a list the operator sets, not per-chain) | Corrective | Strong |

## R88 · An unload during an in-flight approve can report refused for a live session
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Operability
- driver: Claude
- approver: Aaron

If the approval popup unloads (`beforeunload`) while `approve` is in flight, the site gets `Closed without approving.` although the session is live. The site reconnects and finds it.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Reconnecting sends a fresh request for the same key; re-approve with the same site is allowed | Corrective | Partial |

## R89 · Removing a key from me leaves its sessions valid
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Remove takes the key's chain roles but not the sessions it approved: they stay valid until expiry or Revoke on the Sessions card. The same holds for sessions on root (review finding S3). The fix, `allows` checking that `approvedBy` is still in `me`, comes with the security step.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Revoke on the Sessions card | Corrective | Strong |
| Choose short durations when approving | Preventive | Partial |

## R90 · A stolen me key can remove the others
- impact: 4
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Any key in `me` can remove the rest (review finding D4). Recovery and thresholds come in the next step.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Keep keys on devices you control | Preventive | Partial |

## R91 · Removing the last key you hold locks you out of a chain
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

`me` may still have keys, on devices you no longer have. The app warns before you remove this device's own key.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The warning; recovery in the next step | Preventive | Partial |

<!-- R92 is unused. It was "Sessions outlive the key that approved them", added in 1778a1e and removed in 782e60d (plan 30 final review); the number was not reused. -->

## R93 · An admin that is not a KeyGroup locks the admin functions
- impact: 3
- likelihood: 1
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

`isAdmin` calls the admin address on every request. If `admin` is set to a contract that isn't a KeyGroup, or one that reverts, its members are refused. Only `setAdmin` to a KeyGroup is supported.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Only `setAdmin` to a KeyGroup is supported; any admin (any `me` key) can call it | Preventive | Partial |

## R94 · Anyone can spam `act`
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Rating proposed by Claude, left for Aaron. The worker admits a non-writer's `act` tx only for a zero-value call to a contract that answers `eip712Domain()` as "mychain", but anyone can send those. A bad signature or used nonce reverts, but still costs a tx slot and a block entry.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Only a zero-value `act` call to a contract answering `eip712Domain()` as "mychain" is admitted; other txs from a non-writer are refused | Preventive | Partial |
| Reverts are cheap: the checks run before any state change | Preventive | Partial |

## R95 · Blind signing
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Rating proposed by Claude, left for Aaron. The signer signs `data` as bytes; a wallet or `cast` shows hex, not "remove this key". Someone who sends you the JSON to sign could ask for a different action than described. The dialog shows the JSON, but not a decoded call. `purpose` is not bound to the signed bytes, so a hostile app could show one purpose and ask for a different call. A signature whose submit reverted stays valid until its deadline, because the nonce is consumed only on success.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| The dialog shows the full JSON; the app builds it itself and simulates the inner call first | Preventive | Partial |
| A 1 hour deadline limits how long a signed action stays valid | Preventive | Partial |
| Signature is bound to one contract and chain (domain salt, chainId) | Preventive | Effective |

## R96 · A grant's scope is too coarse
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Rating proposed by Claude, left for Aaron. A grant is for one chain, contract and set of functions, and a remembered grant (wallet-local, per origin, chain, contract and key) signs further requests in that scope without asking. Within it, an app can ask for any action: after one consent to "add key", a hostile page of the same origin could sign "add key" for a different key without a prompt in `auto` mode. The scope does not cover action arguments, only the function selector.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `inScope` binds chain, contract, salt and selector in the hashed `Action`; a wider grant than asked is refused | Preventive | Effective |
| `confirm` policy asks before each signature | Preventive | Effective |
| Grants are remembered per origin and revoke forgets them | Corrective | Partial |
| A 1 hour deadline on every signed action | Preventive | Partial |

## R97 · Popup blockers and storage partitioning break a window wallet
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Technology
- driver: Claude
- approver: Aaron

Rating proposed by Claude, left for Aaron. A wallet at a URL opens in a popup, which a blocker may stop if it isn't opened in a click. A browser that partitions storage may give the wallet's popup a different key store than the user's own tab of it, so it shows no keys. A popup reload or navigation ends the link and pending calls reject `unavailable`.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `popupLink.prime()` opens the popup synchronously in the click | Preventive | Partial |
| `unavailable` is shown as copy; the user can choose another wallet or Copy and paste | Corrective | Effective |
| Messages are accepted only from the opened window and its origin | Preventive | Effective |

## R98 · A session grant outlives its local revoke
- impact: 3
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Rating proposed by Claude, left for Aaron. A session-mode grant signs a `Session.approve` for the app's key, which then reads and writes the granted contract until the approval's expiry (30 days by default). Revoking the grant in the wallet forgets it locally, but nothing signs `Session.revoke` on chain yet, so the approved session key keeps working until it expires. Plan 33 must add the on-chain revoke before anything relies on session grants.

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| `inScope` signs only an approve with `chainWrite` false, every grant on the scope's contract, and an expiry at most 31 days away | Preventive | Partial |
| Identity actions refuse session-mode grants; they need the wallet's own signature | Preventive | Effective |
| A chain's sessions list (`revokeSession`) revokes an approval on chain by hand | Corrective | Partial |

## R99 · Wallet ids are app-local names
- impact: 2
- likelihood: 3
- target: 2x2
- appetite: 4
- category: Usability
- driver: Claude
- approver: Aaron

Rating proposed — for Aaron. A key's wallet id is stored in KeyGroup's `signingUrl` and means only what the app that wrote it registered. Another app reading the same KeyGroup may not have registered `simple-wallet`; it gets "not found" and the user must pick another wallet or Copy and paste. A shared naming convention is on the backlog (t-178).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| A missing id is refused with `No wallet "<id>" is set up in this app.` and nothing is sent | Preventive | Effective |
| An empty id falls back to `this-browser`; Copy and paste works for any key | Corrective | Partial |

## R101 · A transaction grant isn't bound to one chain
- impact: 3
- likelihood: 2
- target: 2x2
- appetite: 4
- category: Security
- driver: Claude
- approver: Aaron

Rating proposed by Claude, left for Aaron. Every mychain chain uses chainId 31337, and a transaction carries only its chainId, not the chain's name. So a grant's `chain` binds requests and salted Actions, but not transactions: a narrow transaction grant (one contract, some selectors) signs for that contract address on any mychain chain, and the current key's chain-wide grant (`chain: '*'`, `contract: '*'`, `deploy`) signs any transaction on any of them. A page holding such a grant could have the key sign transactions for a chain the user didn't mean, within what that key may do there. The same was already true of salt-less Actions. (plan 53, ADR-0049; see R56)

A `'*'` grant also signs request auth for anything under `/chains` its key may reach: it reads everything that key can read (state, blocks, events) on every chain, and creates chains. A narrow grant signs only its chain's `nonce`, `submit`, and a `call` whose body's `to` is its contract, each with the body attached so the wallet checks it hashes to the signed `bodySha256` (plan 53 final review).

### Controls
| Control | Type | Effectiveness |
|---|---|---|
| Authority stays in the contracts: a transaction does only what the chain's ChainAccess and Policy allow its sender | Preventive | Partial |
| `'*'` scopes only in wallet mode, through the wallet's own decision (This browser: the user choosing the key; popup wallets confirm on their screen) | Preventive | Partial |
| Sessions revoke the grants they drop; Lock clears the current session | Corrective | Partial |
| Narrow grants sign request auth only for nonce, submit and a call to their contract, the body checked | Preventive | Effective |
| A per-chain chainId (later, as R56) binds each transaction to one chain | Preventive | Full |

