# welive.here

Local test page that plays an external site asking for a session (plan 29). It keeps its own secp256k1 key in `localStorage` (test page only), asks the Chain app for a session on an `OpenKeyValueStore`, then sets and reads values with that key alone, signing with `@evmb/node`.

1. `make dev-services` (worker) and `make app` (Chain app on http://localhost:5174). In the app, on a cloud chain, Set up identity.
2. `bun examples/welive/serve.ts`, then open http://localhost:5180 (`MYCHAIN_URL` overrides the app URL; the port is fixed).
3. Connect (opens the approval popup from the click): approve deploying an Open key–value store. Set a key twice, Get it (the second value). A write to any other contract is refused: `<signer> can't write to <to> on this chain`. Revoke the session in the app and Set is refused.

The page speaks the v1 messages in `packages/app/README.md`; refusals are shown as the worker words them. The worker's CORS allows localhost only (risk R87).
