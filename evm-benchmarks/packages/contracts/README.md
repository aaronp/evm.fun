# @evmb/contracts

Solidity contracts and their compiled artifacts (`bun packages/contracts/build.ts`, then `bun test packages/contracts`).

## Identity and sessions (plan 29, t-151)

- `KeyGroup`: a set of key addresses, `Key { key, addedAt }` (plan 38: metadata moved to `KeyEntries`). `constructor(key, salt, index)`: `index` is the chain's Aliases (zero: none), told of the first key, each `add` and each `remove` (`joined`/`left`, plan 50, ADR-0045); `add(key)`, `remove(key)`, `keys()`, `members()`, `isMember(address)`. Members only (`members only`); other reverts `key exists`, `no such key`, `last key`. Events `KeyAdded`, `KeyRemoved`.
- `Aliases` membership index (plan 50, ADR-0045): `joined(key)` / `left(key)` record `msg.sender` as a group holding `key` (`joined` twice from one group and `left` without a record are no-ops), `groupsOf(key) → address[]` (order not stable: swap-and-pop with a 1-based position map, O(1) per change). Any contract can report, so readers keep only listed key groups. Changed: a fresh local deploy (`make clear-local`).
- `Aliases` display metadata (plan 42, ADR-0046): `meta(name) → string`, `setMeta(name, meta)` (`onlyAdmin`; unknown name reverts `no such alias`), `metas() → string[]` in `all()` order. The meta is JSON `{ label?, icon?, position? }`, stored by name, so removing an alias clears its meta and keeps `metas()` aligned. `all()` and `Alias` keep their shape. Changed: a fresh local deploy (`make clear-local`); the bootstrap deploys it with 3M gas.
- `Profile(me)`: `metadata` (opaque JSON) and named key groups (`setGroup`, `group`, `groups`; zero address removes). Writes by members of `me` only (`me only`); `setGroup("me", …)` reverts `me is reserved`.
- `Session(profile)`: one session per key, `approve(key, siteHash, expiry, chainWrite, grants)`, `revoke`, `get`, `all`, `allows(key, target, write, at)`. Members of the Profile's `me` only. `allows` is true when the session isn't revoked, `at < expiry`, a grant for `target` has the flag, and for a write `chainWrite` is on. Reverts: `bad expiry`, `too many grants` (over 32), `key belongs to another site`, `no such session`. Re-approving the same key (same site) replaces its session and clears `revoked`. `siteHash = keccak256(abi.encode(origin, key))`.
- `ChainAccess.sessions()` / `setSessions(address)` (admin only, zero = off) and `canCall(a, target, write, at)`: `canWrite(a)` / `canRead(a)`, or `Session.allows` when sessions are on. The worker asks `canCall`; existing functions are unchanged. See ADR-0027.

## Signed actions (plan 31, t-163)

- `SignedActions` (abstract; `KeyGroup` and `Session` extend it, and their constructors take a salt): `act(Action{bytes data; bytes32 nonce; uint64 deadline}, bytes sig)` checks an EIP-712 signature and calls itself with `data` as the signer; anyone may submit. Emits `Acted(signer, nonce)`.
- Domain: name `mychain`, version `1`, chainId, verifyingContract and the instance salt; `eip712Domain()` (EIP-5267).
- Reverts: `expired`, `nonce used` (random nonces, kept in a set), `bad signature`, `nested act`. The inner call's revert bubbles up.
- `_sender()` reads a transient `_actor` during the self-call, so it needs solc >= 0.8.28 and cancun. See ADR-0029.

## Policy and key entries (plan 38)

- `Policy(bootstrap, salt)` (`IPolicy`): rules `(target, action) -> IAllows`; `setRule`, `clearRule`, `ruleOf`, `rules()`, `allows(caller, target, action)`. Lookup: `(target, selector)`, else `(target, WRITE)`, else `(address(0), WRITE)`; `READ` is `(address(0), READ)` only; none, or a reverting key set, is a no. `bootstrap` may `setRule` until a rule governs the policy; after that changes are guarded and may not lock the caller out (`would lock you out`). Emits `RuleSet`.
- `rulesFor(IAllows keySet)`: the rules whose key set is `keySet` (plan 49, ADR-0044), a reverse index kept by `setRule` (insert, replace, move between key sets) and `clearRule` / `setRule(…, 0)` (remove); one read, no scan of `rules()`. Its order is not stable (swap-and-pop).
- `Guarded(policy, salt)` (abstract, a `SignedActions`): `allowed` asks `policy.allows(_sender(), this, msg.sig)`, else `not allowed`.
- `KeyEntries(policy, salt)` (`Guarded`): `Entry { key, publicKey, algorithm, name, walletId, addedAt }`; `register`, `update`, `remove` (all `allowed`), `entry`, `entries()`, `has`. `publicKey` is empty or the 65-byte uncompressed key of `key`. Reverts `bad public key`, `key exists`, `no such key`.
