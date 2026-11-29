# simple wallet

A plain-DOM browser wallet on its own origin (5181): holds keys (generate or import), shows grant and sign cards, answers mychain's `mychain-wallet/1` popup protocol, including an app's `generate` and `import` requests (import shows a form here, Import / Cancel; the app never sees the key). Private keys stay on this page.

    make wallet   # or: bun examples/simple-wallet/serve.ts — http://localhost:5181

The Chain app registers it as the `simple-wallet` wallet ("Simple wallet") at `VITE_SIMPLE_WALLET_URL`, default http://localhost:5181. Passphrase prompts use `window.prompt`; remembered grants live in this origin's `localStorage`.

The Chain app's walkthrough "Root moves to a wallet" (profile menu, Walkthroughs) uses it as the `simple-wallet` wallet: start it on 5181 before step 3, generate a key there and add that key to root.
