# @evmb/app

The user-friendly chain app (React 19 + Vite), built from the prototype over `@evmb/workspace` and `@evmb/keys`: app shell, Chains (create locally, deploy with a code or as an issuer, open a shared chain), who has access to a chain, and Contracts (root's Onboarding contract issues, lists and revokes codes). evm.fun (`@evmb/web`) is unchanged. Local only for now: mychain.dev fronts evm.fun.

Run: `make dev-services` (the worker, http://127.0.0.1:8799), then `make app` and open the URL Vite prints, **http://localhost:5174** or the next free port (not 127.0.0.1: the worker's CORS allows `localhost` only). `VITE_WORKER_URL` points the app at another worker. To issue codes, import the root admin key (`ROOT_ADMIN_KEY` from `.env.local`) from the profile menu, add the chain `root` (Chains › Open a chain…), then open Chains › Root › Contracts › Onboarding.

Try sharing with two browser profiles: in profile A, deploy a chain, open it and under Who has access add profile B's address as Read or Write, then Copy link. In profile B (its own key), open the link (`?chain=<id>`, or Chains › Open a chain…) and click Add; the chain appears under Shared with you. Remove A's grant and B sees "Your key can’t read this chain any more." The shared list is per browser and per key. Read means they can see everything on the chain.

Test: `bun test packages/app/test/<file>` one file at a time (Bun can segfault on several, R11). Build: `bun run --cwd packages/app build`.

Known limits (risk R63):
- Two passphrase prompts at once hang the first; the startup "Read root" prompt can overlap a deploy or follow prompt and stall root reads.
- A returning user is asked for the passphrase on every load, because `isIssuer` reads root.
- "Deployed and syncing" is shown even when follow is down.
- `?code=` is lost if no key or workspace exists yet (passphrase cancelled on first run).
- Two tabs opened on first run can each set a different passphrase.

Keys lock after 15 minutes idle, or on Lock in the profile menu (the in-memory signer is dropped).
