# welive.here

Local test page that plays an external site asking for a session (plans 29, 53). It holds no key: it picks a key in the Simple wallet, asks the Chain app for a session on an `OpenKeyValueStore` for that key, then sets and reads values through a wallet session (`createSessions` and `chainClient` from `@mychain/signer`) whose grant covers `set` on that contract alone. It imports only `@mychain/signer`, `@mychain/wallet-window` and viem; its test checks the bundle has no `@evmb/*` code.

1. `make dev-services` (worker). If it says `node: already running` from before this branch, restart it so it has `POST call` and the session gate: `make dev-services-stop && make dev-services`.
2. `make app` (Chain app on http://localhost:5174; if that port is taken it takes the next free one, then run step 4 with `MYCHAIN_URL=http://localhost:<port>/`). In the app, on a cloud chain created on this branch, Set up identity (an older chain says `This chain was created before sessions; create a new chain to use identity.`).
3. `bunx serve --cors examples/market`, then on that chain's Deploy a contract page, Marketplace tab, set Marketplace URL to `http://localhost:3000/index.json`. The approval popup is the same origin, so it uses this URL; without it there is no Open key–value store to deploy.
4. `make wallet` (the Simple wallet on http://localhost:5181; another URL: `SIMPLE_WALLET_URL=… bun examples/welive/serve.ts`).
5. `bun examples/welive/serve.ts`, then open http://localhost:5180. Use `localhost`, not `127.0.0.1`: the worker's CORS allows only `http://localhost:*`. The port is fixed.
6. Connect wallet (opens the Simple wallet from the click; generate a key there if it has none): its keys are listed, the first picked. Pick another to use it instead.
7. Connect (opens the approval popup from the click; one popup per click, so the Simple wallet must still be open from Connect wallet, else the page says `Connect wallet first.`): Deploy a new Open key–value store is chosen; Approve. The Simple wallet then shows the grant request (`set` on that contract); approve it. Set a key twice, Get it (the second value). After a reload the wallet is asked for the grant again on the next Set or Get. The grant and the transactions use chainId 31337: every mychain chain has that chainId, and the grant names the chain too.
8. A write to any other contract is refused by the wallet before anything reaches the worker: in the page's console run `welive.write('<address>')` with the address of the chain's `profile` (from the app's contract list). The page shows `wallet refused: out-of-scope` (with the wallet's words, if any). `welive.write(to, data)` signs `data` (default `set("a", "1")`) to `to` through the session.
9. Forget revokes the wallet grant and drops the app's reply. Revoke the session in the app and Set is refused by the worker.

A wallet key approved for welive's Session is bound to this site (its `siteHash` is this origin's and the key's): the chain's Session refuses the same key for a second site, so an approval asked for it there reverts (`key belongs to another site`). Use another key for another site.

The wallet grant is narrow, so it signs the worker's request auth only for what the page needs: this chain's `nonce`, `submit`, and a `call` to the store itself, each with its body attached for the wallet to check (ADR-0049).

The page speaks the v1 messages in `packages/app/README.md`; refusals are shown as the worker words them. The worker's CORS allows localhost only (risk R87).
