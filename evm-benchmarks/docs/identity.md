# Identity, Profiles and Sessions

Status: slice 1 is built (plan 29: `KeyGroup`, `Profile`, `Session`, the worker gate and the approval page; spec [`superpowers/specs/2026-11-27-sessions-design.md`](superpowers/specs/2026-11-27-sessions-design.md)); root is born with `me` (plan 30, [`superpowers/specs/2026-11-27-root-identity-design.md`](superpowers/specs/2026-11-27-root-identity-design.md)); signed actions (plan 31, [`superpowers/specs/2026-11-28-signed-actions-design.md`](superpowers/specs/2026-11-28-signed-actions-design.md)): keys can be added or removed, and a session revoked, with a signature from a key this browser doesn't hold; the contract also allows a signed approve, but the approval popup still needs a held key. The rest is working notes, built up together, not yet a design. Marked **(proposal)** where it's Claude's suggestion,
not an agreed decision.

## Why

Separate **key management and signing** from mychain.dev's chains and contracts. Your keys live on your devices, in
wallets, or on other sites; the chain only records which public keys are yours and which short-lived session keys
you've approved. Your digital identity is then composed from keys created on different devices and different
domains, each added by a device you already trust.

## Decided so far

- Keys the chain verifies are **secp256k1** (the EVM checks these natively; ED25519 would cost ~1M gas a check).
- The case study: two domains, **mychain.dev** (this app) and an external site, **welive.here**.
- Everything here lives on the user's **personal chain**; shared chains come later (open question 4).
- Keep it as simple as possible: no pending-request contract (SessionToken is dropped, open question 2). A security
  hole that needs one gets posed as a "what if…?" below first.
- Keys are grouped into **Identity contracts**, not tagged. A Profile lists them by name, and one reserved name holds
  the keys that can approve sessions.
- A session's access is a **SessionACL**, either `live` (a query run at request time) or `fixed` (resolved when the
  session is approved). ChainAccess enforces it per contract.

## Entity model

Kept current as the design changes. Names are working names.

```mermaid
erDiagram
    Profile ||--|{ KeyGroup : "names (me reserved)"
    KeyGroup ||--o{ Key : holds
    Registry ||--o{ Entry : lists
    Entry }o--|| Contract : "names and tags"
    Policy ||--|{ Rule : has
    Rule }o--|{ KeyGroup : "lets approve"
    Rule }o--|| Target : "on"
    Target ||--o| Contract : "a contract"
    Target ||--o| Tag : "or a tag"
    Tag }o--o{ Entry : groups
    Session }o--|| Key : "approved by"
    Session ||--|| SessionACL : "stamped with"
    SessionACL ||--o{ Rule : "live: copies rules"
    SessionACL ||--o{ Grant : "fixed: flattened"
    Grant }o--|| Contract : "read/write on"
    ChainAccess ||--o{ Session : "checks"
    ChainAccess ||--|| Registry : "resolves tags"

    Profile {
        string metadata "pics, settings, prefs"
    }
    Key {
        address publicKey
        string algorithm
        string name
        string signingUrl
    }
    Entry {
        string name
        address target
        string recipe
        bytes32 abiHash
        string params
        string_list tags
    }
    Rule {
        bool read
        bool write
    }
    Session {
        address sessionKey "signs requests"
        bytes32 siteHash "hash(domain, key)"
        uint64 expiry
        bool chainWrite
    }
    SessionACL {
        string kind "live or fixed"
    }
    Grant {
        bool read
        bool write
    }
```

| Entity | Lives in | What it is |
| --- | --- | --- |
| Profile | one contract per user | Profile metadata and the named KeyGroups; `me` is reserved. |
| KeyGroup | one contract each | Public keys with algorithm, device name, signing URL. Secured like any contract. |
| Registry | `Aliases`, extended | Names, recipes, ABI hashes and tags of deployed contracts. |
| Policy | a Policies contract **(proposal)** | Named, saved rule lists. Copied into sessions, never referenced. |
| Rule | inside a Policy | "Keys in these KeyGroups may approve sessions with up to read/write on this contract or tag." |
| Session | Session contract | Session key, site hash, expiry, `chain-write`, and its SessionACL. |
| SessionACL | inside a Session | `live` (the rules, run at request time) or `fixed` (flattened grants per contract). |
| ChainAccess | exists, extended | The gate: a live session that allows the call, or a KeyGroup key calling `Session.approve`. |

**The gate, per request:**
1. Is the sender calling `Session.approve`, and is it in a KeyGroup? Then let it through; Session checks the rules.
2. Otherwise, is there a live session for the sender, with `chain-write` for a write?
3. Does its SessionACL allow this call on the target contract?
   - **fixed:** the target is in its grants with the right flag.
   - **live:** the target, or one of its tags in the Registry, matches a rule with the right flag.

## The model (Aaron's list, with challenges)

Aaron's mental model, names open to change:

1. the deployed contracts themselves, at whatever address;
2. a contract registry: each contract's address, friendly name, ABI, HTTP API link;
3. contract tags (or groups): a set of contract addresses against a name;
4. contract policies: a contract or tag against read/write permissions;
5. a resolved policy: the flattened list of contract addresses and read/write settings;
6. a session policy: either the query or the resolved policy (`live` vs `fixed`);
7. ChainAccess, which checks the session policy;
8. one Profile contract per user: profile metadata (pics, settings, prefs), but mostly the links to identities, or
   perhaps **key groups**, a better name;
9. the Identity / KeyGroup contracts: lists of public key / algorithm / metadata (device name);
10. Session, Onboarding, HttpApi and other contracts, left out here.

To answer "what can a key outside `me` approve?", a policy (4) references one or more key groups: "which keys are
associated with these contracts".

**Challenges (proposal):**
- **2 and 3 are one contract.** Tags are a field on a registry entry, with a `tag → address` index for the gate's
  one-read check. The existing `Aliases` registry is the place.
- **Don't store the ABI or the HTTP API link in the registry.**
  - An ABI on chain costs a lot of gas and duplicates what's already known: store its hash, plus the recipe, which
    already says where the source is (built-in, marketplace or draft).
  - The HTTP API link is already derivable: an HttpApi is itself a registry entry whose params name its target
    (plan 28's `apisFor`). A stored link could go stale.
- **5 and 6 aren't separate things.** The session policy (6) *is* the union, and the resolved policy (5) is just its
  `fixed` arm. Then 4, 5 and 6 become one type with two forms:
  - a **policy** is a list of rules (4);
  - a session stores either those rules (`live`) or their flattening (`fixed`), which is 5 and 6 together.
- **What does a key group on a policy mean?** It could mean "these keys may *use* these contracts directly", or
  "these keys may *approve sessions* for them". Proposal: both, as flags on one rule, making a policy a plain ACL:
  `rule = { keyGroups, target: contract | tag, read, write, grant }`. `grant` lets the group's keys approve sessions
  for up to that rule's read/write. `me` implicitly has every flag on everything. Then ChainAccess checks one
  question for every sender: is it in a key group whose rule allows this, or does it hold a live session whose
  policy allows it?
- **Answer (Aaron): allow both if it's simple, or make Session the single seam.** A key group's keys never use
  contracts directly. To act, a key approves a session for one of its own keys. That gives every action a session's
  limited scope and TTL, and the audit history of sessions.
  **Proposal: Session as the single seam**, because it's the simpler of the two:
  - **Rules are only grant rules.** `rule = { keyGroups, target: contract | tag, read, write }` means "keys in these
    groups may approve sessions with up to this read/write on this target". No `grant` flag.
  - **The gate has two paths.** ChainAccess lets a sender through when (a) it holds a live session whose policy allows
    the call, or (b) it's in a key group and is calling `Session.approve`. The Session contract checks the rules at
    approval time.
  - **`me` too.** A `me` key approves itself a session to tag contracts or edit key groups, like `sudo` with a TTL. If
    every session lapses, path (b) still works, so you can't lock yourself out.
  - **No new key needed.** A device can approve a session for its own key and then sign with that same key. In the
    app this could follow the key store's 15-minute unlock: unlocking approves a session for the unlock window.
  - **Cost:** one extra signed transaction before a device's first action, and again whenever its session lapses.
- **KeyGroup over Identity.** "Identity" reads as the whole person, which the Profile already is. KeyGroup says what
  the contract holds. The app can still label them "Identities".

The collapsed list: contracts (1); Registry (2–3); Policies (4); Session with its `live | fixed` ACL (5–6);
ChainAccess (7); Profile (8); KeyGroups (9).

## The pieces

- **Identity** (contract, any number). A list of public keys, each with optional metadata: algorithm (`secp256k1`
  for now), a name (`work laptop`), and a **signing URL** to send signing requests to. An Identity contract is just a
  deployed contract, so it's secured the same way as everything else here: who can change it is a SessionACL
  question.
- **Profile** (contract, one per person, on their personal chain). A list of named Identity contracts: the default
  reserved one, plus e.g. `social` or `finance`, whose keys are on different devices and wallets. The name is what a
  tag used to be.
  - **The reserved identity** holds the keys that can approve sessions and change the Profile. Candidate names are
    `chain-identity`, `me`, and `sessions`, the last meaning "the keys which can approve sessions". **(Proposal:**
    `me`, which matches the app's Contacts, where your own entry is "You" with id `me`.)
- **Session** (contract). Approved sessions: session public key (address), `hash(domain, session key)` for the site it
  was granted to (see the FAQ on which sites you use), expiry, `chain-write`, and its **SessionACL**. The chain's
  equivalent of a JWT.
  - It has an **HTTP API** (plan 28), so other sites can read that a domain / public key / expiry is approved. That
    read is informative: it tells a site the session exists, it doesn't grant anything by itself.
- **SessionACL.** `{ kind: 'live', query } | { kind: 'fixed', contracts: [address, read, write][] }` (open question 3).
- **Registry** (housekeeping). The chain owner deploys whatever contracts they want and names and tags them here.
  **(Proposal:** extend the existing `Aliases` contract, which already names each deployed contract with its recipe,
  rather than adding a new one; tags are the new part.)
- **Policy.** A named, saved query or list, e.g. "welive.here data: KeyValueStore read+write". The user finds or
  creates one to satisfy a request, and it's copied into the session's SessionACL. (Called *policy* so it isn't
  confused with the Profile.)
- **ChainAccess** (exists). The chain's own gate: on each request it checks that the sender's session is live and that
  its SessionACL allows read or write on the contract being called. It gives the chain orthogonal, flexible
  permissions: per contract, independent of what each contract does itself.
  **(Proposal:** its `admin` becomes "any key in the reserved identity" rather than one address.)
- **Contract ACL (Aaron's call).** Unify and simplify: the gate owns per-contract read/write, and a contract's own
  ACL covers only contract-specific logic the gate can't express. That logic may reuse or extend this ACL work;
  later, a grant's `read/write` could become a set of actions per contract (e.g. `canTransferFrom`).
  Contracts can use the same mechanism for their own `allows(caller, subject, owner)` checks (the
  shape already in `IAllows`). An Identity contract is itself something `allows` can check: "is this key in Aaron's
  `social` identity?"

## Case study: mychain.dev + welive.here

1. **Bootstrap on mychain.dev.** You visit mychain.dev on your laptop. It generates a secp256k1 key on the device and
   creates your personal chain. It deploys your reserved Identity with that key, and your Profile listing it.
2. **welive.here makes its own key.** On welive.here, the site generates a secp256k1 key in its own origin. mychain.dev
   never sees its private half.
3. **welive.here asks for a session.** It opens mychain.dev (popup or embedded iframe) and sends the request by
   message: its public key, what it wants (ABI or ABI hash, tags), and a ttl. The browser tells mychain.dev the
   sender's origin. A redirect is designed for too (open question 5).
4. **You approve on mychain.dev.** mychain.dev shows who's asking (the welive.here origin) and what for (e.g. "a
   KeyValueStore in your `welive.here` tag"). You pick or create a matching policy, choose `live` or `fixed`, whether
   to give `chain-write` (you can say no), and the duration. You sign the Session transaction with a key from your
   reserved identity.
5. **Optionally, a contract just for welive.here.** In the same approval you deploy a contract for welive.here's data
   (e.g. a KeyValueStore registered and tagged `welive.here`) and scope the session to read/write on **just that
   contract**.
6. **Optionally, add the welive.here key to an identity:**
   - to your reserved identity: welive.here becomes part of your identity, and it can approve sessions like your
     laptop can;
   - or to your `social` identity: other contracts, and other people's shared chains, can then trust it as
     "socially you", and it can approve sessions within the `social` identity's limit (open question 3).
7. welive.here then signs its writes with its key. ChainAccess checks that its session is live and that its
   SessionACL grants write on that contract.

## Root, rotation and recovery (in design)

The next step after slice 1: a brand-new deployment starts with only `ROOT_ADMIN_KEY`. You set up root's Profile, add
a key of your own, rotate the root key out, and then create and deploy a new chain (an access code, as today) with
the new key.

**Decided:**
- **A chain's admin is its `me` KeyGroup.** ChainAccess, Onboarding's code issuers and the worker's "who may list
  codes" check all ask whether a key is in `me`. One list instead of three, and the worker's `ROOT_ADMIN` setting
  stops being the authority once root has a `me`.
- **A `recovery` KeyGroup** (e.g. a paper key kept offline) can reset `me`: replace its keys and threshold. Any `me`
  key can remove another (a lost device); recovery is the backstop if a stolen key takes `me` over.
- **An approval threshold** (like KERI's `kt`): how many keys of a group must sign. It starts at 1 and is raised as
  devices are added. It belongs in policy, as the general way to say "how many keys are required".

**Proposals:**
- Only `recovery` changes `recovery`; otherwise a thief holding `me` replaces it first. This is our version of KERI's
  pre-rotated next keys (later, recovery could be published only as a hash until it's used).
- A session dies with its approver: `Session.allows` also checks that `approvedBy` is still in `me`, so removing a
  stolen key (or a reset) ends every session it approved.
- A threshold can't exceed the group's key count; a removal that would drop below it is refused.
- Thresholds above 1 work by propose and confirm on chain: one key proposes the change, others confirm it from their
  own devices, and it runs at the threshold. Each confirm is an ordinary signed transaction, so the worker still
  checks one signer per request. At threshold 1 a proposal runs at once.
- Per-action rules later (e.g. `canTransferFrom`) get a new ChainAccess function then, rather than a selector argument
  on `canCall` now: old chains keep their ChainAccess, so the worker would need a fallback for an unused argument.

## Open questions

1. **Where scope is enforced.**
   **See also:** the chain policy design (t-174) addresses this.
   **Answer:** ChainAccess permits chain writes from senders with an approved session carrying a `chain-write`
   scope. It's granted when approving the key, but you can choose not to. The Session contract has an HTTP API, so
   other sites can see that a domain / public key / expiry is approved. That's informative, not a grant.
   **Challenge:** `chain-write` lets a key send transactions to *any* contract on your chain, so a contract that only
   asks "is this a chain writer?" would be open to that key.
   **Answer:** the chain's ACL resolves the contract addresses for the session (see ChainAccess under The pieces). A
   session key gets read or write only on the contracts its SessionACL allows, whatever each contract checks itself.
   **Challenge (open):**
   - **Reads that aren't per contract.** A call names its contract, but the chain also serves blocks, transactions,
     logs and receipts, which hold every contract's data. Proposal: a session key gets only calls to the contracts its
     SessionACL covers. Chain-wide reads (blocks, transactions, logs) stay with chain readers.
   - **Calls inside a contract.** The gate checks the contract the key calls, not what that contract calls next (those
     calls come from the contract, not the key). That's the usual EVM model; noted so nobody expects otherwise.
   - **Deploying.** A session key can't deploy contracts unless its SessionACL explicitly says so. **(Proposal)**
2. **Is SessionToken needed?**
   **Answer:** no, leave it out for now. It came from following OAuth 2.1's flows. Bring it back only if a "what
   if…?" shows a hole that needs it (request replay is posed in the FAQ).
3. **What does a scope look like, and who can grant it?**
   **See also:** the chain policy design (t-174) addresses this.
   **Answer:** read/write flags against a contract address. A contract's ACL is then simple: is there a live session
   for the signer, and does it grant read/write on this contract?
   **Answer (requests):** a requesting site describes what it wants rather than naming addresses. It can give a
   contract ABI (or its hash), tags, or both:
   - "a KeyValueStore contract in your `social` tag";
   - "full access to your `welive.here` tag".
   The user finds a policy that matches, or creates one, and it's copied into the session.
   **Answer (when the query runs): the SessionACL is `live` or `fixed`.**
   - **fixed:** the query (tags, ABI) is resolved when the session is created, and the session stores the result:
     read/write per contract address.
   - **live:** the session stores the query itself, and it's run at request time. Tagging another contract
     `welive.here` later grants it to every live session whose query names that tag.

   This keeps the decision in two places only:
   1. what's stamped on the Session contract, which the user can choose per session;
   2. how ChainAccess uses it: for `fixed`, look the contract up in the list; for `live`, test the contract against
      the query.

   To guard against a wrong tag, mychain.dev warns when you tag a contract, e.g. "this gives 2 live sessions access".
   **Answer (who can grant):** keys aren't tagged. They live in named Identity contracts listed on the Profile, and
   the reserved identity's keys can approve sessions.
   **Notes (proposal):**
   - **Live costs no more than fixed.** At request time the gate only tests one contract: is this address tagged
     `t`, and does its ABI hash match? With the registry keeping `tag → address → bool` and each contract's ABI hash,
     that's a couple of storage reads, never a scan.
   - **A policy is copied, not referenced.** The session doesn't point at the policy, so editing a policy doesn't
     change sessions already granted. A live session follows its *tags*, not later edits to the policy.
   - **Other identities approve within a limit.** *(Superseded by the `grant` flag on policy rules, under The
     model.)* A key can approve only a session that sits inside what its key group's rules `grant`, so it can't grant
     more than its group has. `me` has no limit.
   - **A live session can grow after approval.** One approved by a `social` key grows when a reserved key tags another
     contract `social`. That's the user's own later decision, made with the warning above.
   **Challenge (open):**
   - **An ABI matches an interface, not a contract.** Matching by ABI hash says the contract *looks like* a
     KeyValueStore, which is enough for picking among your own contracts. The registry's recipe (source hash) is the
     stronger match when it matters.
   - **"Inside the limit" for two live queries.** `live: tag social` is inside `live: tag social`. But is
     `live: tag social and KeyValueStore` inside it? Proposal: a live query is inside a limit when it names every tag
     the limit names, since adding conditions only narrows it. A fixed list is inside when every listed contract
     passes the limit's test at approval time.
4. **Shared chains.**
   **See also:** the chain policy design (t-174) addresses this.
   **Answer:** later, and only for shared chains. Get personal chains right first, with HTTP endpoints for Profile,
   Identity and Session. A shared chain can then record "Susie" as a contact whose identities or sessions are at a
   URL, and its contracts use that. (This fits plan 27's Contacts, where a contact's keys can come "From a URL".)

5. **A redirect flow, made secure.**
   **Closed 2026-11-29: no redirect flow (Aaron, plan 33); wallets are reached via popup/iframe message or as a library.**
   The design below is kept for the record. Popup or iframe for now, but design for a redirect too. Is a cloud-hosted
   personal chain the only way to make it secure, and if so is that justified?
   **Proposal:** no, the cloud isn't required. The hole is that nothing proves the requester is the site at the
   callback. OAuth's fix works here: a one-time code that only the callback receives.
   1. welive.here redirects you to mychain.dev with its key K, what it wants, ttl, a callback URL on its own origin,
      and a `state` value.
   2. You approve on mychain.dev. It records the session as **pending** with `hash(code)`, then redirects to the
      callback with `code` and `state`.
   3. welive.here checks `state` (so it ignores codes for requests it never made), signs the code with K, and sends
      it back. The session becomes live only for a valid code signed by K.
   evil.example can't finish this. If it names welive.here's callback, the code goes to welive.here, which never
   signs it with evil.example's key. If it names its own callback, the approval screen shows evil.example.
   How step 3 reaches your chain:
   - **Local chain (in your browser):** welive.here redirects back to mychain.dev with the signed code, and
     mychain.dev activates the session. This takes a second redirect but needs no cloud.
   - **Cloud chain:** welive.here sends the signed code straight to the chain, one redirect fewer. The chain must
     accept `activate` from a key with no session yet. There's a precedent: the `join` route already lets a
     non-writer submit a `claim(code)` to ChainAccess.

   The pending session plus code is SessionToken in all but name, kept only for the redirect flow.
   Another way, not chosen: welive.here's server signs the request with a site key published at a well-known URL.
   It needs no round trip, but every site needs a server and a published key, and a leak of that key affects all
   its users.

## Out of scope (noted)

- **Listing sessions vs checking one per domain.** Whether the Session HTTP API can list sessions, or only answer
  "does this key have a session for this domain?". See the FAQ on which sites you use.

## FAQ — "but what if …?"

**…a site fakes being welive.here?** With a plain redirect, evil.example could send you to mychain.dev saying
"welive.here wants a session for key K", with K being evil.example's own key. You'd approve what looks like
welive.here, and evil.example would hold a working session. In OAuth, the code is only returned to the registered
redirect URI, which stops this. Here nothing secret comes back, because the session is already on chain. A popup or
iframe fixes it: the browser tells mychain.dev the real origin of the message, and the session records that origin.
Popup or iframe is the flow for now; a redirect is designed for too (open question 5).

**…a request is replayed?** Replaying a request only shows the approval screen again: nothing is granted without
you signing. Replaying the signed approval transaction is stopped by the chain's own nonce and timestamp checks.
**(Open:** a session request could carry a nonce that Session records, so the same request can't be approved twice
by accident.)

**…a site asks for a session for a key it doesn't hold?** The session is useless to it: every write still has to be
signed with that key.

**…I lose my only device?** Then you lose the only key in your reserved identity, and with it control of your
Profile. A second key there (another device, or a key held on another site) is one recovery path; the `recovery`
KeyGroup, e.g. a paper key, is the other (see Root, rotation and recovery).

**…someone steals one of my devices?** Remove its key from any other `me` key; its sessions end with it. If the thief
gets there first and removes your keys, your `recovery` key resets `me`. Raising the threshold above 1 stops one
stolen key acting alone.

**…welive.here turns out to be malicious, or its key leaks?** Its session is limited to its SessionACL, ideally
read/write on just its own contract, and it expires. You can revoke the session, and remove its key from any
identity you added it to, from any key in your reserved identity.

**…a `social` key tries to approve a session on my finance contracts?** Refused: a key approves only within its
identity's limit (open question 3).

**…a `social` key tries to add itself to my reserved identity?** Refused: changing the Profile or an identity is
the reserved identity's job, unless you grant otherwise. Identity contracts are secured like any other contract.

**…welive.here clears its storage and loses its key?** It asks for a new session; the old one expires on its own.

**…welive.here's server wants to check who you are?** It reads your Session contract's HTTP API to see that its key
has a live session for your Profile.

**…I don't want every site to see which other sites I use?** The session doesn't store the requesting site's domain.
It stores `hash(domain, session key)`, so a reader must know both to check whether a key has a session on a site.
Session keys are created per site, so some-valid-site.com can only ask about its own key. Asking "is this key also
on some-bad-site.com?" just gets "no".
**Challenge:**
- Domains are easy to guess. Someone who can list sessions sees each key and its hash, and can try a list of likely
  domains against each one. The hash stops casual reading, not a determined reader. The real protection is per-site
  keys plus limiting who can list: on a personal chain that's only you and sessions with read access, and the HTTP
  API can offer a lookup by key (`sessions/:key`) without a list.
- **(Proposal:** mychain.dev refuses to approve a key that already has a session for a different site, so per-site
  keys are enforced rather than hoped for.)
- The session key itself is visible as the sender of every write. That's fine: it's per site and links to nothing
  else.

**…the session key expires mid-use?** Writes start failing with a clear error; welive.here asks again.

**Why not ED25519 or passkeys?** The chain can only check secp256k1 cheaply. Other algorithms can still be used
off-chain for prompting, but the transaction that approves a session must be signed by a secp256k1 key.
