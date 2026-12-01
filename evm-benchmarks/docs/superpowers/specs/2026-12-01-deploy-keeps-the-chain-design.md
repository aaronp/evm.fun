# Deploy keeps the chain — design (short)

Date: 2026-12-01 · Status: draft for approval · Plan 47 (B) · Follows plan 46 / ADR-0041

## Intent

Aaron: "our 'deployment' logic only depends on whether the deploying contract is able to successfully redeem an access
code against an onboarding contract: that the on-chain check logic passes (the code hashes and remaining allocations and
ttl all pass)."

Today the app's deploy already gates on root's Onboarding (`redeem(code, chainId)` → `isDeployAllowed`), but it also
sends two set-up txs that put a **new** ChainAccess and Aliases on the chain, with the deploying key as sole admin. The
worker serves through those, the chain's own governance (`admins`), grants and sessions pointer are set aside, and names
are copied across afterwards (which can fail: "Retry copying names"). The worker also still accepts a second deploy path:
a code claimed on root's ChainAccess (`claim`), used by the evm.fun playground (`packages/web`).

## Goals

- **The worker serves a deployed chain with its own contracts.** The create request carries the dump and the chain's
  Aliases address; the worker reads `Aliases.access()` from the dump to find its ChainAccess, checks both have code, and
  records them. No set-up txs; no admin-equals-signer check (the chain's own ChainAccess governs from then on).
- **One deploy rule:** a chain is created only when `Onboarding.isDeployAllowed(signer, chainId)` on root is true (after the
  signed `redeem`, as today). The `claim` form (root ChainAccess codes) is removed from the worker and the client.
- **Root's own creation** stays the bootstrap case: the root admin creates `root` without a code; its dump carries its own
  ChainAccess and Aliases like any chain.
- **The app:** `create` sends `{ dump, aliases, chainId, redeem }`; `copyNames`, the `names not copied` state, "Retry
  copying names" and plan 46's deploy caveats (Approve hint's "…and set up identity there", Access section's "Access you
  grant here doesn't carry over yet", ADR-0041 / R71 notes) go — grants, `admins`, sessions and identity carry over.
- **The playground (Aaron: A):** its Deploy installs ChainAccess and Aliases into its own chain first (locally, signed by
  its key, so it is that chain's admin), then deploys through root's Onboarding like the app (redeem a code). Its **join**
  (claiming an invite on the *target* chain's ChainAccess) is contract logic on that chain and stays.
- **Docs:** ADR-0042; ADR-0041 / architecture's known-limit paragraph updated; R71 closed.

## Non-goals

- A single transport interface in the workspace (the audit found the remaining branches are transport only).
- Migrating chains already deployed with the old set-up (their worker records keep their access/aliases).

## Approaches

- **A. The worker adopts the chain's own Aliases/ChainAccess; one Onboarding rule; playground moved onto it (chosen,
  Aaron).**
- **B. Keep the playground's claim path.** Smaller, but a second deploy rule outside Onboarding.

## Claude's calls

- The request names the Aliases address (rather than the worker scanning the dump): cheap and explicit; the worker still
  verifies it by reading `access()` from the dump.
- No "signer must be admin" check: the redeem decides whether you may deploy; the chain's ChainAccess decides everything
  after. A dump whose ChainAccess has another admin is that admin's chain.
- Old local chains created before plan 38 (no ChainAccess/Aliases) can't deploy: `This chain predates key entries; create a new one.` (existing copy).
