# simple wallet

A plain-DOM browser wallet on its own origin (5181): holds keys (generate or import), shows grant and sign cards, answers mychain's `mychain-wallet/1` popup protocol. Private keys stay on this page.

    bun examples/simple-wallet/serve.ts   # http://localhost:5181

Point the Chain app's wallet URL at it. Passphrase prompts use `window.prompt`; remembered grants live in this origin's `localStorage`.
