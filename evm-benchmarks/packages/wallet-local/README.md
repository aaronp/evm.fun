# @mychain/wallet-local

`localWallet(ks, policy, store?)`: a `Wallet` over any key store (`keys()` and `resolve(address, purpose).withSigner`, as `@evmb/keys`' `KeyStore`). `policy.decide` answers each grant (key, mode, `auto` or `confirm`); `policy.confirm` is asked before each signature of a `confirm` grant. Signatures are checked with `inScope` and a revoked grant refuses even through a signer taken earlier. With a `Storage`, approved grants are remembered per (origin, chain, contract, key) and returned without asking again when the requested scope is the same.

It depends only on `@mychain/signer` and `viem`; the key store is a structural type.
