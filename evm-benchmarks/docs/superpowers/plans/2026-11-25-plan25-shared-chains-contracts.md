# Shared chains, chain access and contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a chain by its id ("Shared with you"), let a chain's admin add and remove readers and writers by
pasting an address, and show a chain's contracts as the prototype does, with Onboarding as a contract on root.

**Architecture:** `@evmb/workspace` gains shared records (per key, in this browser only) and access and contract
reads. Access and readability come from existing signed worker routes (`GET /chains/<id>`, `GET /chains/<id>/nodes`),
not followers. Grants are ordinary `ChainAccess` txs. `@evmb/app` adds Open a chain, the `?chain=` link, a shared
chain detail, "Who has access", and a Contracts view that hosts the existing Onboarding page. The worker is unchanged.

**Tech Stack:** Bun workspace, TypeScript, viem, React 19 + Vite, `bun test` (renderToString for the app),
in-process worker harness (`packages/workspace/test/harness.ts`).

**Spec:** `docs/superpowers/specs/2026-11-25-shared-chains-contracts-design.md`

## Global Constraints

- **Chain id input:** trim it and lowercase it. Valid ids are `root` or a lowercase UUID (`CHAIN_ID_RE` from
  `@evmb/node`).
- **Address input:** trim it. It must be `0x` followed by 40 hex digits, in any case. Comparisons are
  case-insensitive.
- **Workspace refusal strings (exact):**
  - `bad chain id`
  - `no such chain`
  - `no access to this chain`
  - `bad address`
  - `already a reader`
  - `already a writer`
  - `already the admin`
  - `can’t remove the admin`
  - `can’t remove yourself`
- **App copy (exact):**
  - `Open a chain…` and `Chain id`;
  - `Added “<name>”.`;
  - `That isn’t a chain id.`;
  - `There’s no chain with that id.`;
  - `Your key can’t read that chain. Ask its owner to add you.`;
  - `Your chains`, `Shared with you` and `Nothing shared with you yet`;
  - `Shared with you. It lives in the cloud.`;
  - `Your key can’t read this chain any more.` and `Remove from this browser`;
  - `Who has access`, `Read`, `Write`, `Admin`, `Add`, `Remove` and `Copy link`;
  - `That isn’t an address.`;
  - `Read means they can see everything on this chain.`;
  - `Contracts`, `All contracts`;
  - `Choose a chain to see its contracts.` and `Deploy this chain to add contracts.`;
  - `Own rules · 1 role` and `Chain access`.
- **Default name of a shared chain:** `Root` for `root`, otherwise `Chain <first 8 chars of id>`.
- **Shared records are per key.** `chains()` lists a `shared` record only when its `by` equals `me`,
  case-insensitively. Nothing is added automatically; root is added by its id like any other chain.
- **No "Who has access" section on root.**
- **One signing action at a time in the UI.** In the workspace, txs on one chain go one at a time.
- **Never commit:** `design/`, `.env.*`, the root `package.json`, `docs/adr/card.json`, `docs/schedule/card.json`.
  Commit with `git commit --only -m … -- <paths>`, ending the message with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **The app is local only:** `make app` serves on localhost:5174 (or the next free port). Don't touch processes on
  5173, 8080 or 3025.

## Review Focus

1. A pasted id with spaces or capitals (` 4B9A…-… `) resolves to the same chain, not `bad chain id` (Task 1 test).
2. Adding an id that's already in the list (my own deployed chain, or a shared one) returns the existing record
   and never creates a duplicate `shared` record (Task 1 test).
3. An address pasted in checksum case is matched against members stored in lowercase, for `already a …`,
   for the admin and for me (Task 2 test).
4. After switching keys, the other key's shared chains are hidden. A chain whose access was revoked shows the
   "can't read any more" state rather than an empty or broken page (Task 1 and Task 3 tests).
5. Revoking someone who is both a reader and a writer removes both roles, so they can't read afterwards (Task 2 test
   and the e2e).

---

### Task 1: Workspace — shared chains

**Files:**
- Modify: `packages/workspace/src/storage.ts` (status adds `'shared'`), `packages/workspace/src/workspace.ts`
- Modify: `packages/node/src/client.ts`. Widen `accessTx`'s `fn` union with `'addReader' | 'addWriter'`; this
  task's tests and Task 2 use it.
- Test: `packages/workspace/test/shared.test.ts`
- Test: `packages/node/test/router-onboarding.test.ts`, or the closest existing router test. Add tests only if
  none already pins both behaviours.

**Interfaces:**
- Produces:
  - `ChainRecord.status: 'local'|'unfinished'|'deployed'|'shared'`
  - `Workspace.openShared(id: string, name?: string): Promise<ChainRecord>`
  - `Workspace.forget(id: string): Promise<void>`
  - `Workspace.canRead(id: string): Promise<boolean>`: `client.info`, where 403 gives false and 404 throws `no such chain`
  - `chains()` filters shared records by `by === me`
  - `follower(id)` and `follow(id)` accept `shared` as well as `deployed`
- `WorkspaceStorage` gains `remove(id: string): Promise<void>`, implemented in Memory and IndexedDb.

- [ ] **Step 1: Failing tests** in `shared.test.ts`, using `startWorker()` from the harness:
  - `openShared adds a readable chain as shared, by me, named "Chain <8>"`: deploy a chain as A, add B as a reader
    with a raw `accessTx(…, 'addReader', B)` tx; B's `openShared(id)` gives `status 'shared'`,
    `by === B`, and the name `Chain ${id.slice(0, 8)}`.
  - `openShared normalises " <ID UPPERCASE> "`: gives the same record as the lowercase id.
  - `openShared("root") is named Root for the root admin`.
  - `openShared refuses: "nope" → bad chain id; unknown uuid → no such chain; unreadable chain → no access to this chain`.
  - `openShared of a chain already listed returns it unchanged`: A's own deployed chain stays `deployed`, and a
    second `openShared` of a shared chain gives no duplicate.
  - `shared records are per key`: B's shared chain doesn't appear in a Workspace opened for C on the same storage.
  - `forget removes only shared records`: `forget(localId)` throws `chain <id> is local, not shared`.
  - `canRead turns false after the owner removes the reader`.
- [ ] **Step 2:** Run `bun test packages/workspace/test/shared.test.ts` and expect FAIL.
- [ ] **Step 3:** Implement. Map `NodeError` 404 to `no such chain` and 403 to `no access to this chain`. A shared
  record has `{id, name, desc: '', createdAt, status: 'shared', by: me}`.
- [ ] **Step 4:** Run `bun test packages/workspace packages/node` and expect PASS.
- [ ] **Step 5:** Commit `feat(workspace): add a chain by id — shared, per key (t-151)`.

### Task 2: Workspace — access, grants and contracts; headless e2e

**Files:**
- Modify: `packages/workspace/src/workspace.ts`. Create `packages/workspace/src/access.ts` if it keeps
  workspace.ts readable: pure helpers for address checks and role merging.
- Modify: `packages/workspace/scripts/e2e-onboarding.ts`
- Test: `packages/workspace/test/access.test.ts`

**Interfaces:**
- Consumes: Task 1's `shared` records, `client.nodes(id)` → `NodesView` (`admin`, `readOpen`,
  `members: {address, role, deploy}[]`), and `accessTx`.
- Produces:
  - `type Role = 'admin'|'writer'|'reader'`
  - `Workspace.access(id): Promise<{ admin: Address; members: { address: Address; role: 'writer'|'reader' }[]; me: Role }>`
    - The admin is excluded from `members`, and each address appears once with its highest role.
    - `me` is `'reader'` when only `readOpen` lets me read.
  - `Workspace.grant(id, address: string, role: 'read'|'write'): Promise<void>`
  - `Workspace.revoke(id, address: string): Promise<void>`
  - `type ContractView = { name: string; address: Address; recipe: string; params: string; access: Address }`
  - `Workspace.contracts(id): Promise<ContractView[]>`
    - Root goes through `onRoot`.
    - Any other `deployed` or `shared` chain uses a follower that is opened, read and disposed, with a
      `ponytail:` note naming the per-chain cache.
    - A `local` chain gives `[]`.
- Txs on one chain are serialised by a per-chain promise chain. Reuse the `serial` pattern keyed by id.

- [ ] **Step 1: Failing tests** in `access.test.ts`:
  - `access lists admin, members by highest role, and me`: after `grant(B, 'read')` and `grant(C, 'write')`,
    `members` is `[{B, reader}, {C, writer}]` and `me` is `admin`.
  - `grant refuses bad address, already a reader, already a writer, already the admin`: pass `B` in checksum case
    after granting it in lowercase, which gives `already a reader`.
  - `revoke removes every role; B can't read afterwards`: grant B read and then write; revoke B; B's
    `canRead(id)` is false.
  - `revoke refuses the admin and me`: gives `can’t remove the admin` and `can’t remove yourself`.
    The admin is `me` here, so check the admin refusal first.
  - `contracts on root lists onboarding`: one entry named `onboarding` whose `address` is the health's
    `root.onboarding`.
  - `contracts on a fresh deployed chain is []`, and `contracts on a local chain is []`.
- [ ] **Step 2:** Run `bun test packages/workspace/test/access.test.ts` and expect FAIL.
- [ ] **Step 3:** Implement.
  - **Grant tx:** use `client.nonce(id)` and `client.submit(id, [accessTx(...)])`, then `mined(...)`, as `rootTx` does.
  - **Revoke:** send `removeWriter` before `removeReader`.
  - **Pre-checks:** the refusals before signing come from `access(id)`.
- [ ] **Step 4: Extend `e2e-onboarding.ts`** with a two-key section:
  1. Sue deploys a chain.
  2. `openShared` by Bob refuses with `no access to this chain`.
  3. Sue grants Bob `read`, so Bob's `openShared` works, his `access().me` is `reader`, and his `contracts()` is `[]`.
  4. Sue revokes Bob, so Bob's `canRead` is false.
  5. The root admin's `contracts('root')` includes `onboarding`.
- [ ] **Step 5:** Run `bun test packages/workspace packages/node` and expect PASS. Then run `make e2e-node`
  (outside the sandbox) and expect `ALL PASS` for both suites.
- [ ] **Step 6:** Commit `feat(workspace): chain access — list, grant, revoke; contracts by alias (t-151)`.

### Task 3: App — Open a chain, `?chain=` link, shared chains in the list and detail

**Files:**
- Create: `packages/app/src/chains/OpenChainModal.tsx`
- Modify: `packages/app/src/chains/{ChainList,ChainDetail,view}.tsx|ts`, `packages/app/src/App.tsx`
- Test: `packages/app/test/shared.test.tsx`

**Interfaces:**
- Consumes: Task 1's `openShared`, `forget`, `canRead`, and `access(id).me` from Task 2.
- Produces: `view.ts` `openRefusalCopy(reason: string): string`, which maps the three reasons above and passes any
  other reason through unchanged. `ChainDetail` takes the selected chain's `me?: Role` and `readable?: boolean`.

- [ ] **Step 1: Failing tests** in `shared.test.tsx`:
  - `openRefusalCopy maps bad chain id, no such chain, no access to this chain`, using the exact copy.
  - `chain list has Your chains and Shared with you sections; empty shared shows "Nothing shared with you yet"`.
  - `a shared row shows the "Shared with you" badge`.
  - `?chain=ABC opens Open a chain pre-filled and adds nothing`: use a stub context as in chains.test.tsx and assert
    that `openShared` is not called.
  - `shared chain detail shows "Shared with you. It lives in the cloud." and You: Reader`.
  - `an unreadable shared chain shows "Your key can’t read this chain any more." and Remove from this browser`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement.
  - **Open a chain:** an `Open a chain…` button sits beside `New chain`. On success, select the new chain and show
    the notice `Added “<name>”.`
  - **The `?chain=` link:** read it once at startup, as `?code=` is, then remove it with `history.replaceState`.
  - **Shared chain detail:** General has the local name and description with Save changes, plus
    `Remove from this browser`, which calls `forget`. Deployment is replaced by the shared line.
  - **Readability check:** ChainDetail calls `canRead(id)` for a shared chain when it opens. Show the "can't read"
    state on false.
- [ ] **Step 4:** Run `bun test packages/app` and `bun run --cwd packages/app build`, and expect PASS.
- [ ] **Step 5:** Commit `feat(app): open a chain by id or link; shared chains (t-151)`.

### Task 4: App — Who has access

**Files:**
- Create: `packages/app/src/chains/AccessSection.tsx`
- Modify: `packages/app/src/chains/ChainDetail.tsx`, `packages/app/src/chains/view.ts`
- Test: `packages/app/test/access.test.tsx`

**Interfaces:**
- Consumes: Task 2's `access`, `grant` and `revoke`.
- Produces: `view.ts` gains:
  - `accessRows(a): { address: string; short: string; badge: 'Admin'|'Read'|'Write'; canRemove: boolean }[]`.
    The admin row comes first, and `canRemove` is false for the admin and for me.
  - `accessErrorCopy(reason)`, which maps `bad address` to `That isn’t an address.` and passes any other reason through.

- [ ] **Step 1: Failing tests:**
  - `accessRows puts Admin first without Remove, members with Read/Write, and no Remove on me`.
  - `the section shows on a deployed chain where me is admin, not on root, not for a reader`.
  - `Add with a bad address shows "That isn’t an address."`: call the extracted submit handler with a stub
    workspace that rejects with `bad address`.
  - `Copy link is <origin><pathname>?chain=<id>`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement the prototype's Chain access layout, without contacts or groups.
  - **Rows:** short address, a badge, and `Remove`.
  - **Add row:** an address field, a Read/Write select, and `Add`.
  - **Note:** `Read means they can see everything on this chain.`
  - **Copy link:** uses `navigator.clipboard`, and the link is also shown as selectable text.
  - **After an action:** reload `access(id)` after each grant or revoke. Disable Add and Remove while one is in flight.
- [ ] **Step 4:** PASS + build.
- [ ] **Step 5:** Commit `feat(app): who has access — add and remove readers and writers (t-151)`.

### Task 5: App — Contracts view; Onboarding becomes a contract

**Files:**
- Create: `packages/app/src/contracts/{ContractsPage,ContractCard,ContractDetail}.tsx`, `packages/app/src/contracts/view.ts`
- Modify: `packages/app/src/shell/Nav.tsx`, `packages/app/src/App.tsx`, and
  `packages/app/src/onboarding/OnboardingPage.tsx`. Its header becomes `Access · <chain name>`, and a non-issuer
  sees the issuer-only message with no form.
- Test: `packages/app/test/contracts.test.tsx`

**Interfaces:**
- Consumes: Task 2's `contracts(id)`, and the existing OnboardingPage.
- Produces: `contracts/view.ts` `contractCard(c: ContractView, chainName: string): { name; type; sub; desc; perm; short; opensOnboarding: boolean }`.
  - `onboarding` → type `Access`, the prototype's Onboarding template description, perm `Own rules · 1 role`, and
    `opensOnboarding` true.
  - Any other contract → type `Custom`, the alias name, desc `''`, and perm `Chain access`.

- [ ] **Step 1: Failing tests:**
  - `contractCard maps onboarding to the Onboarding template and others to Custom`.
  - `nav shows Contracts under Chains with the selected chain's count, and no Onboarding item`.
  - `no chain selected shows "Choose a chain to see its contracts."`
  - `a local chain shows "Deploy this chain to add contracts."`
  - `opening onboarding on Root shows the Onboarding page with header "Access · Root"`.
  - `a non-issuer sees "Only people with this contract’s Issuer role can see its codes." and no Issue code`.
  - `another contract's detail shows name, address, recipe and params`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement the prototype's "contracts: browse" cards and its second-tier list (`All contracts N`,
  grouped by type).
  - **Loading:** load `contracts(selectedId)` when the Contracts view opens or the selected chain changes.
  - **Nav:** remove the standalone Onboarding nav item. Delete any code that only served it.
- [ ] **Step 4:** PASS + build.
- [ ] **Step 5:** Commit `feat(app): contracts view; Onboarding is a contract on root (t-151)`.

### Task 6: Docs, board, risks

- [ ] **Step 1: Docs, board and risks.**
  - **`packages/workspace/README.md`:** document shared chains, access, grants, contracts and the refusal strings.
  - **`packages/app/README.md`:** explain how to try sharing with two browser profiles. To issue codes, open the
    chain `root`, then Contracts › Onboarding.
  - **Risks:**
    - Note on R63, or a new entry: the shared list is per browser.
    - New entry: a reader sees the whole chain, and it's permanent until removed.
  - **Board:** add a t-151 child card for this step, with a DoD whose browser check is unticked, in Doing.
  - **Card t-156:** remove the Onboarding nav limit if it lists one.
  - **Regenerate the cards:**
    - `node_modules/.bin/agile card|badge docs/board/board.md docs/board`
    - `node_modules/.bin/risk-register card|badge docs/risks/risks.md docs/risks`
- [ ] **Step 2:** Commit `docs: shared chains, chain access, contracts — READMEs, risks, board (t-151)`.
