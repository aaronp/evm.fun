# Plan 53: One current key — SigningSession delegating to a wallet — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace "You" with one current key, a SigningSession that delegates every signature to the chosen wallet,
usable by the Chain app and by welive.here with only `@mychain/signer`.

**Architecture:** `@mychain/signer` gains transaction and request payloads, chain-wide scopes, `SigningSession`,
`createSessions` and a minimal chain client; the wallets sign the new kinds; the Workspace and app run on `sessions`.

**Tech Stack:** TypeScript, viem, React, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-12-01-signing-session-design.md`](../specs/2026-12-01-signing-session-design.md)

## Global Constraints

- `Payload = { kind: 'typed'; typedData } | { kind: 'transaction'; tx: { chainId: number; nonce: number; to?: Address; data: Hex; gas: string } } | { kind: 'request'; request: { method: string; target: string; bodySha256: string; ts: string; nonce: string } }`. `Signer.sign` resolves a 65-byte signature for `typed` and `request`, and the serialized signed transaction for `transaction` (eip1559, value 0, maxFeePerGas 0, maxPriorityFeePerGas 0 — today's `TX`).
- `Scope` gains `contract: Address | '*'`, `chain: string | '*'`, `deploy?: boolean`. `inScope(scope, mode, p)` per kind as the spec says; `protocol.ts` validates the new shapes; `'*'` grants only in `wallet` mode.
- `SigningSession = { key: Address; wallet: string; grant: Grant; account: LocalAccount }`; `createSessions(wallets: Wallets)` → `{ current(): SigningSession | undefined; choose(wallet: string, r: GrantRequest): Promise<SigningSession>; clear(): void; onChange(fn: (s?: SigningSession) => void): () => void }`.
- `chainClient(url: string, account: LocalAccount)` → `{ nonce(chain), submit(chain, txs: Hex[]), call(chain, to, data) }` with the worker's request auth (`cf-chain v1`, `x-ts`/`x-nonce`/`x-sig`), moved with `signRequest`, the session message types and `abiHash` into `@mychain/signer`; `@evmb/node` re-exports them unchanged.
- `@mychain/signer` imports only viem (no `@evmb/*`).
- Workspace: `Workspace.open({ …, sessions })` replaces `me` and `keys` for signing; reads without a current session throw `SignInNeeded`; no local/deployed or root-id branching.
- App copy: "You" → "current key" (profile menu `Current key`; Sign in unchanged in wording); docs updated.
- Tests one file at a time; no servers on 5173/5174/8080 (welive's own 5180 only in its own test harness if it already does); never wrangler login/deploy. Commits `git commit --only -m "…" -- <paths>` (git add new files first), trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md` or `bun.lock`.

## Review Focus

1. A narrow grant refuses a transaction to another contract, a deploy, another selector, and a request for another chain (Task 1).
2. A popup wallet signs a transaction and a request over postMessage; a closed popup rejects `unavailable` (Task 2).
3. Switching the current key mid-session: the next send and read use the new key; no Workspace reopen; a locked key → Sign in (Task 4).
4. welive.here's bundle contains no `@evmb/*` code (Task 5).

---

### Task 1: @mychain/signer — payloads, scopes, SigningSession, createSessions
**Files:** `packages/signer/src/{types,scope,protocol,index}.ts`, new `packages/signer/src/session.ts`; tests in `packages/signer/test/` (scope, protocol, a new session test with the memory wallet).
- [ ] Failing tests (Review Focus 1; `createSessions` choose/clear/onChange; the account adapter signs each kind through the grant). Implement. Run the signer test files → PASS. Commit `feat(signer): transaction and request signing, chain-wide scopes, SigningSession`.

### Task 2: Wallets sign the new kinds
**Files:** `packages/signer/src/memory.ts`, `packages/wallet-local/src/index.ts`, `packages/wallet-window/src/{client,serve}.ts`, `examples/simple-wallet/*`; their tests and the conformance suite.
- [ ] Failing tests (each wallet signs a transaction and a request in scope, refuses out of scope; Review Focus 2). Implement. Run signer conformance, wallet-local, wallet-window, simple-wallet tests → PASS. Commit `feat(wallets): sign transactions and requests within a grant`.

### Task 3: The minimal chain client moves into @mychain/signer
**Files:** new `packages/signer/src/client.ts`; `packages/node/src/{auth,client,sessions}.ts` re-export; tests.
- [ ] Failing tests (`chainClient` against the worker harness: nonce, submit, call; signatures verify with node's `recoverSigner`). Implement. Run signer client test, node client/auth/router tests → PASS; worker bundle builds. Commit `feat(signer): a minimal chain client`.

### Task 4: Workspace and app run on sessions
**Files:** `packages/workspace/src/workspace.ts` (and test harness), `packages/app/src/{state.tsx,App.tsx,…}` (profile menu Current key, Sign in, New chain default), docs (architecture, READMEs, ADR-0049).
- [ ] Failing tests (Review Focus 3; a key in a second wallet as the current key sends a transaction). Implement. Run the workspace and app test files the change touches → PASS; `bun run build`. Commits `feat: one current key — the workspace signs through a SigningSession` and `docs: one current key (ADR-0049)`.

### Task 5: welive.here on @mychain/signer only
**Files:** `examples/welive/{main.ts,index.html,README.md,main.test.ts}`.
- [ ] Failing test (Review Focus 4: build the page and assert no `@evmb` code; the flow with a memory wallet). Implement. Run welive's test → PASS. Commit `feat(examples): welive.here signs through a wallet session`.
