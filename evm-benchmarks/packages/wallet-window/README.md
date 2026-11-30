# @mychain/wallet-window

Both ends of the `mychain-wallet/1` protocol over `postMessage`.

- `windowWallet(open)`: a `Wallet` whose answers come from another window. `open` gives a `Link`; it is opened on
  first use, reused while open and reopened once closed. Replies are matched by id; a pending call rejects
  `unavailable` when the link closes (checked every 250 ms). There is no other deadline: consent may take minutes.
- `serveWallet(wallet, link, { origins? })`: answers requests on the wallet's page. The grant request's `origin` is
  the browser event's, never the message's. Messages from origins outside `origins`, or that `parseRequest` rejects,
  get no reply. Grants go over the wire by a random id, bound to the origin that got them; an unknown id is `revoked`.
  A thrown `WalletError` keeps its code; anything else is `unavailable`.
- `popupLink(url)`: the app's end; opens a popup, talks only to it at `url`'s origin, resolves on its `ready`.
  `popupLink(url).prime()`, called synchronously in a click, opens the popup before any await (popup blockers).
- `openerLink()`: the wallet page's end; talks to `window.opener`, locked to the first origin it hears from.
- `memoryLinks(clientOrigin, walletOrigin)`: two linked ends in memory, for tests.

Depends only on `@mychain/signer`. `bun run build` writes `dist/`; `bun run test` runs the tests.
