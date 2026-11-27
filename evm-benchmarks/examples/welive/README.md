# welive.here

Local test page that plays an external site asking for a session (plan 29). It keeps its own secp256k1 key in `localStorage` (test page only), asks the Chain app for a session on an `OpenKeyValueStore`, then sets and reads values with that key alone, signing with `@evmb/node`.

1. `make dev-services` (worker). If it says `node: already running` from before this branch, restart it so it has `POST call` and the session gate: `make dev-services-stop && make dev-services`.
2. `make app` (Chain app on http://localhost:5174; if that port is taken it takes the next free one, then run step 4 with `MYCHAIN_URL=http://localhost:<port>/`). In the app, on a cloud chain created on this branch, Set up identity (an older chain says `This chain was created before sessions; create a new chain to use identity.`).
3. `bunx serve --cors examples/market`, then on that chain's Deploy a contract page, Marketplace tab, set Marketplace URL to `http://localhost:3000/index.json`. The approval popup is the same origin, so it uses this URL; without it there is no Open key–value store to deploy.
4. `bun examples/welive/serve.ts`, then open http://localhost:5180. Use `localhost`, not `127.0.0.1`: the worker's CORS allows only `http://localhost:*`. The port is fixed.
5. Connect (opens the approval popup from the click): Deploy a new Open key–value store is chosen; Approve. Set a key twice, Get it (the second value).
6. A write to any other contract is refused: in the page's console run `welive.write('<address>')` with the address of the chain's `profile` (from the app's contract list). The page shows `refused: <signer> can't write to <address> on this chain`. `welive.write(to, data)` signs `data` (default `set("a", "1")`) to `to` with the session key.
7. Revoke the session in the app and Set is refused.

The page speaks the v1 messages in `packages/app/README.md`; refusals are shown as the worker words them. The worker's CORS allows localhost only (risk R87).
