# Plan 46: The same on every chain — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nothing a user sees depends on where a chain runs or on its being root, except root's Onboarding as the
worker's access-code check; the entity diagram matches what is built.

**Architecture:** The workspace reads a chain's ChainAccess and identity from the chain itself (`onChain`, Aliases
`access()`), writes grants with `calls`, and signs actions through one path (`signedThrough`) on every chain — only the
final send differs (local dump vs worker). The app drops its local/root gates. Docs redraw the diagram.

**Tech Stack:** TypeScript, viem, React, `bun:test`.

**Spec (Aaron, 2026-12-01, approved):** "We really need to get to a simple place, where the smart contracts hold the
logic, and our 'deployment' logic only depends on whether the deploying contract is able to successfully redeem an
access code against an onboarding contract: that the on-chain check logic passes (the code hashes and remaining
allocations and ttl all pass)." Approved items: (1) redraw the entity diagram from what's built; (2) offer every kind on
every chain, refused only by the contracts — Profile and Sessions install on local chains; Onboarding installs on any
chain (only root's issues the codes the worker accepts); plus the where-it-runs audit's smells #2–#11 (below). The
deploy change (#1: the worker keeps the chain's own ChainAccess and Aliases; deploy depends only on redeeming a code
against root's Onboarding) is **plan 47 (B)**, not here.

Audit smells in scope (file:line as of b06779c+):
- #2 `workspace.ts` `lookup` (~885): local → null / `Identity needs a cloud chain.`; reads `access` from the worker's `info()`.
- #3 `app/src/apps/kinds.ts` `can: cloud` on Profile and Sessions.
- #4 `App.tsx` `loadIdentity` only for deployed/shared (`cloudId`).
- #5 `ChainDetail.tsx` / `IdentityCard.tsx` `local` prop and its "Identity needs a cloud chain." copy.
- #6 `ChainDetail.tsx` Identity card hidden on root by id.
- #7 `ChainDetail.tsx` Access section hidden on root by id and on local chains by status.
- #8 `workspace.ts` `access`, `grant`, `revoke`, `accessTxs`, `groupAdmin`: worker-only (`nodes()`, `client.submit`).
- #9 `ApprovePage.tsx` chain list excludes root and local chains.
- #10 `workspace.ts` `act` on local chains: sent from `me`, ignores `signWith` and the eligible-key check.
- #11 `App.tsx` WalletPage `onLoadGroups` only `inCloud`.
- Genuine limit: `ApiPage.tsx` shows a copyable worker URL on a local chain — label it `Works after you deploy.` (keep Try it).

## Global Constraints

- No user-visible behaviour may branch on `ChainRecord.status` or `chain.id === 'root'`, except: root's Onboarding as the code issuer (the Onboarding page's issue/codes UI may say, on a non-root Onboarding, `The server accepts codes only from root's Onboarding.`), opening someone else's chain (needs the worker), the `unfinished` install refusal, and presence fields (`seenAt`, `behind`) that only the worker knows.
- Transport choices (dump vs worker request) stay; they must give the same answer.
- Removed copy: `Identity needs a cloud chain.`, `Onboarding can only be installed on Root.`
- Local chains: grants/revokes go into the dump via `calls`; access is read from ChainAccess on the chain. Presence columns show `—` on a local chain.
- Tests one file at a time; no servers on 5173/5174/8080; never wrangler login/deploy. Commits: `git add <new files>`, `git commit --only -m "…" -- <paths>`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git stash`; never commit `docs/board/board.md` or unrelated files.

## Review Focus

1. A local chain: Set up identity → Profile and Sessions installed; the Identity card shows keys; site approvals list it (Tasks 1, 2).
2. Root: its chain page shows Identity and Access like any chain, governed by its ChainAccess (Task 2).
3. Grant a reader on a local chain → the dump's ChainAccess has it; after deploy (today's worker) — out of scope, B (Task 1).
4. Sign with another wallet's key on a local chain → that key signs (an `act` through `signedThrough`), not "You" (Task 1).
5. Onboarding installed on a non-root chain → its view shows the server note; root's Onboarding unchanged (Task 2).

---

### Task 1: Workspace: identity, access and signing the same on every chain

**Files:** Modify `packages/workspace/src/workspace.ts`; Test `packages/workspace/test/samechain.test.ts` (new), update `identity.test.ts`, `access.test.ts`, `actions.test.ts`, `grant-many.test.ts`, `signin.test.ts` where they assert the old local refusals.
**Interfaces:** `identity(id)`, `setupIdentity(id)`, `sessions`, `approveSession`, `revokeSession`, `sessionGrant`, `access(id)`, `grant`, `grantMany`, `revoke`, `act`/`calls` keep their signatures; they now work on local chains. `access(id)` on a local chain returns members from ChainAccess with presence fields empty.
- [ ] **Step 1: Failing tests** on a local chain: `setupIdentity` installs `me`/`profile`/`sessions` and turns sessions on; `identity` returns the view; `grant(reader)` then `access` lists it; `revoke` removes it; an `addKey` signed with another registered wallet's key (`signWith`) is sent as that key's `act` (assert the KeyGroup sees the signer, not `me`); root: `identity('root')` works as before.
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement** (read ChainAccess via Aliases `access()` through `onChain`; grants via `calls`; `act` through `signedThrough` everywhere, final send `localTxs` or the worker).
- [ ] **Step 4:** Run `samechain.test.ts`, `identity.test.ts`, `access.test.ts`, `actions.test.ts`, `grant-many.test.ts`, `signin.test.ts`, `keygroups.test.ts`, `keyentries.test.ts`, `admin.test.ts`, `workspace.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(workspace): identity, access and signing work the same on every chain`.

### Task 2: App: no local or root gates

**Files:** Modify `packages/app/src/apps/kinds.ts` (no `cloud` can; Onboarding `can` removed), `App.tsx` (identity for any chain; WalletPage groups for any chain), `chains/ChainDetail.tsx`, `identity/IdentityCard.tsx` (no `local` prop/copy; no root id checks), `identity/ApprovePage.tsx` (list by `identity(c).on` only), `apis/ApiPage.tsx` (URL label on local chains), `onboarding/OnboardingPage.tsx` (server note on a non-root Onboarding); Test `packages/app/test/kinds.test.ts`, `identity.test.tsx`, `chains.test.tsx`, `approve.test.tsx`, `apis.test.tsx`, `onboarding.test.tsx`.
- [ ] **Step 1: Failing tests:** `available` on a local chain includes Profile, Sessions, Onboarding; IdentityCard renders its Set up action for a local chain (no `Identity needs a cloud chain.`); ChainDetail on root shows the Identity and Access sections; ApprovePage keeps root and local chains whose identity is on; ApiPage on a local chain shows `Works after you deploy.`; OnboardingPage for a non-root Onboarding shows `The server accepts codes only from root's Onboarding.`
- [ ] **Step 2:** Run → FAIL. **Step 3: Implement.**
- [ ] **Step 4:** Run those files plus `walkthrough.test.ts`, `wallets.test.ts`, `apps.test.tsx`, `appview.test.tsx`; `bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(app): no local or root gates — the contracts decide`.

### Task 3: Docs: the entity diagram from what's built

**Files:** `docs/architecture.md` (Entities: every contract a chain can hold — Aliases (inventory), ChainAccess, KeyGroup, KeyEntries, Policy, Profile, Session, Onboarding, HttpApi, Token, AllowList — what governs each, and Identity marked `not built (plan 39)`; the where-it-runs principle and the worker's one special case), `docs/adr/decisions.md` (ADR-0041: the same on every chain; deploy depends only on redeeming a code against root's Onboarding — the deploy part lands in plan 47), `packages/app/README.md`, `packages/workspace/README.md`.
- [ ] **Step 1:** Write them in each file's format (mermaid erDiagram as today).
- [ ] **Step 2: Commit** `docs: the same on every chain (ADR-0041); entity diagram from what's built`.
