# @evmb/contracts

Solidity contracts and their compiled artifacts (`bun packages/contracts/build.ts`, then `bun test packages/contracts`).

## Identity and sessions (plan 29, t-151)

- `KeyGroup`: a set of public keys with metadata, `Key { key, algorithm, name, signingUrl, addedAt }`. The constructor takes the first key; `add`, `remove`, `keys()`, `isMember(address)`. Members only (`members only`); other reverts `key exists`, `no such key`, `last key`. Events `KeyAdded`, `KeyRemoved`.
- `Profile(me)`: `metadata` (opaque JSON) and named key groups (`setGroup`, `group`, `groups`; zero address removes). Writes by members of `me` only (`me only`); `setGroup("me", …)` reverts `me is reserved`.
- `Session(profile)`: one session per key, `approve(key, siteHash, expiry, chainWrite, grants)`, `revoke`, `get`, `all`, `allows(key, target, write, at)`. Members of the Profile's `me` only. `allows` is true when the session isn't revoked, `at < expiry`, a grant for `target` has the flag, and for a write `chainWrite` is on. Reverts: `bad expiry`, `too many grants` (over 32), `key belongs to another site`, `no such session`. Re-approving the same key (same site) replaces its session and clears `revoked`. `siteHash = keccak256(abi.encode(origin, key))`.
- `ChainAccess.sessions()` / `setSessions(address)` (admin only, zero = off) and `canCall(a, target, write, at)`: `canWrite(a)` / `canRead(a)`, or `Session.allows` when sessions are on. The worker asks `canCall`; existing functions are unchanged. See ADR-0027.

## Signed actions (plan 31, t-163)

- `SignedActions` (abstract; `KeyGroup` and `Session` extend it, and their constructors take a salt): `act(Action{bytes data; bytes32 nonce; uint64 deadline}, bytes sig)` checks an EIP-712 signature and calls itself with `data` as the signer; anyone may submit. Emits `Acted(signer, nonce)`.
- Domain: name `mychain`, version `1`, chainId, verifyingContract and the instance salt; `eip712Domain()` (EIP-5267).
- Reverts: `expired`, `nonce used` (random nonces, kept in a set), `bad signature`, `nested act`. The inner call's revert bubbles up.
- `_sender()` reads a transient `_actor` during the self-call, so it needs solc >= 0.8.28 and cancun. See ADR-0029.
