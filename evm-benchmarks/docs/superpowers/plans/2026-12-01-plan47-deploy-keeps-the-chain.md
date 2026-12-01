# Plan 47: Deploy keeps the chain — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployed chain is served with its own ChainAccess and Aliases; the only deploy rule is root's Onboarding
(`isDeployAllowed` after a signed `redeem`); the claim form, set-up txs and name copying go.

**Architecture:** The worker's create takes `{ dump, aliases, chainId, redeem }` and reads `Aliases.access()` from the
dump. A node helper `prepareChain` installs ChainAccess + Aliases into a dump locally (for root's bootstrap, scripts,
tests and the playground). The workspace sends its chain as is and drops `copyNames`. The playground prepares its chain
then deploys through root's Onboarding.

**Tech Stack:** TypeScript, viem, Bun, React, `bun:test`, the in-process worker test harness.

**Spec:** [`docs/superpowers/specs/2026-12-01-deploy-keeps-the-chain-design.md`](../specs/2026-12-01-deploy-keeps-the-chain-design.md)

## Global Constraints

- `CreateChainRequest = { dump: SerializedState; aliases: Address; chainId?: string; redeem?: Hex }` — no `setup`, no `claim`.
- Worker create: rejects with 400 `aliases is not an Aliases contract in this chain` when the address has no code or `access()` fails / returns an address with no code; records `access` and `aliases` meta from the dump; no signer-is-admin check.
- Deploy rule: a non-root chain is created only when root's `Onboarding.isDeployAllowed(signer, chainId)` is true (redeem first when `redeem` is sent — unchanged). Root: only the root admin, no code (unchanged).
- `prepareChain(account: LocalAccount, dump?: SerializedState): Promise<{ dump: SerializedState; aliases: Address; access: Address }>` in `@evmb/node` (client side): applies `setupTxs` to the dump (or a fresh genesis) in an in-process node; the account is ChainAccess's admin.
- Removed: `claim` (router, client `CreateChainRequest`, `NodeClient.createChain`), `checkSetup` use in create, `copyNames`, the `names not copied` state and `Retry copying names`. `claimTx` stays (joining a chain claims an invite on that chain's ChainAccess).
- Plan 46 caveats reverted: Approve hint back to `Works after you deploy.`; the Access section's `Access you grant here doesn't carry over yet.` removed (keep `Works after you deploy.` for the Copy link on a local chain); ADR-0041 / architecture / R71 notes updated.
- Local only: never wrangler login/deploy; tests via the in-process worker harness; no servers on 5173/5174/8080. Tests one file at a time. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md` (Aaron has staged edits there).

## Review Focus

1. Deploy a local chain with `admins`, a reader grant and identity set up → on the worker the same ChainAccess admin (`admins`), the reader, and `sessions` are in force; no names copied, nothing to retry (Tasks 1, 2).
2. A create whose `aliases` isn't an Aliases (EOA, a token) → 400 with the copy, the code not spent if the redeem wasn't sent; a redeemed code with a bad dump → the existing 502 path (Task 1).
3. A create with a granted chainId but a different signer → 403 `not allowed to create this chain` (unchanged) (Task 1).
4. The playground deploys a chain that had none of our contracts → it gets ChainAccess + Aliases with its key as admin, then deploys via a code redeemed on root's Onboarding (Task 3).
5. Root bootstrap (`make dev-services` path: node/scripts/bootstrap.ts) still creates root (Task 1).

---

### Task 1: Node: the worker adopts the chain's own contracts; one deploy rule

**Files:** Modify `packages/node/src/client.ts` (types, `prepareChain`, `createChain` body), `packages/node/src/router.ts` (`#createChain`, `#createGranted`, `create`), `packages/node/src/service.ts` (`ChainService.create`: from `aliases` not `setup`), `packages/node/src/index.ts` (export `prepareChain`), `packages/node/scripts/bootstrap.ts`, `e2e.ts`, `throughput.ts`; tests in `packages/node/test/` that create chains (switch to `prepareChain`), `router-onboarding.test.ts` (claim-form tests removed; new cases).
- [ ] **Step 1: Failing tests:** create with a prepared dump + its `aliases` → info's `access`/`aliases` are the dump's; ChainAccess admin unchanged (not the signer when the dump's admin is another key); a non-Aliases address → 400 with the copy; a create without a grant → 403; the claim form is gone (a body with `claim` → 400 or ignored → 403); root creation by the root admin with a prepared dump works.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** Run every node test file that creates chains, one at a time, plus `acl`, `service`, `client`, `router-*`, `follower*` → PASS.
- [ ] **Step 5: Commit** `feat(node): a deployed chain keeps its own ChainAccess and Aliases; deploy only through Onboarding`.

### Task 2: Workspace and app: send the chain as is; drop name copying; revert the caveats

**Files:** Modify `packages/workspace/src/workspace.ts` (`create`: `{ dump, aliases, chainId, redeem }`; delete `copyNames`, the names-not-copied record state and its retry), `packages/workspace/src/storage.ts` if the record keeps the local aliases only for the retry; app: `chains/ChainDetail.tsx`, `chains/view.ts` (no Retry copying names), `identity/ApprovePage.tsx`, `chains/AccessSection.tsx` (caveats per Global Constraints); tests `packages/workspace/test/workspace.test.ts`, `calls.test.ts`, `admin.test.ts`, `samechain.test.ts` (+ a deploy-carries-over test), app `approve.test.tsx`, `contact-access.test.tsx`, `chains.test.tsx`.
- [ ] **Step 1: Failing tests:** Review Focus 1 end to end on the harness (deploy a local chain with `admins`, a reader and identity → `adminOf`/`access`/`identity` on the deployed chain match); the record has no names-not-copied state; app copy per Global Constraints.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** Run the listed files and `identity`, `install`, `signin`, `keygroups`, `keyentries`, `access`; app `identity`, `walkthrough`, `apps`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat: deploy keeps the chain — grants, admins and identity carry over`.

### Task 3: Playground: prepare the chain, deploy through Onboarding; docs

**Files:** Modify `packages/web/src/cloud/deploy.ts` (prepare with `prepareChain` → `registry.replaceState` with the prepared dump; chainId = a new UUID; `redeemTx` on root's Onboarding with the code; `createChain({ dump, aliases, chainId, redeem })`), its UI copy if it mentions the old claim; `packages/web` tests for deploy; Docs: `docs/adr/decisions.md` (ADR-0042: deploy keeps the chain; one deploy rule; Claude's calls marked), ADR-0041 known-limit text, `docs/architecture.md` (remove the plan-47 known limit), `docs/risks/risks.md` (close R71), `packages/node/README.md`, `packages/workspace/README.md`, `packages/web/README.md` if present.
- [ ] **Step 1: Failing test:** the playground deploy (with the in-process worker) prepares a plain chain and deploys it with a code issued on root's Onboarding; the deployed chain's ChainAccess admin is the playground key.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.** **Step 4:** Run the web deploy test and `cd packages/web && bun run build` (if it has one) → PASS.
- [ ] **Step 5: Commit** `feat(web): the playground deploys through root's Onboarding` and `docs: deploy keeps the chain (ADR-0042)`.
