# @evmb/keys

Keys behind interfaces: `KeyVault`, `KeyScope` (`withSigner`), `KeyGenerator`, and `UnlockProvider`/`Unlocked`. `BrowserKeyVault` keeps keys in IndexedDB (`KeyPersistence`; in-memory for tests), encrypted with AES-256-GCM under HKDF-SHA256 of the unlock secret; the passphrase provider stretches the passphrase with PBKDF2-SHA256 (600,000 iterations). WebCrypto only; depends on viem only; no UI copy or React. Each key is protected by one of several providers, chosen when it is made or imported (`generate(mechanism?)`, `importKey(k, mechanism?)`): the passphrase provider; `passkeyProvider` (one WebAuthn passkey per browser, PRF output as the secret; a cancelled sheet throws `cancelled`); or `noneProvider` (a random secret kept in meta, never prompts). A key opens by the mechanism it was stored with. A wrong passphrase throws `Wrong passphrase` and leaves storage untouched. Risk R63, ADR-0026, ADR-0034.

Test: `bun test packages/keys`.
