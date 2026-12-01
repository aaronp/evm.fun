# @evmb/app

The user-friendly chain app (React 19 + Vite), built from the prototype over `@evmb/workspace` and `@evmb/keys`: app shell, Chains (create locally, deploy with a code or as an issuer, open a shared chain), who has access to a chain (by name, from Contacts), Contacts (people, devices and groups with their public keys), and Contracts (root's Onboarding contract issues, lists and revokes codes; each chain's contracts are apps: install built-in and marketplace kinds and your own drafts, and open each on its own view with a gear for the rest). evm.fun (`@evmb/web`) is unchanged. mychain.dev fronts evm.fun.

Run: `make dev-services` (the worker, http://127.0.0.1:8799), then `make app` and open the URL Vite prints, **http://localhost:5174** or the next free port (not 127.0.0.1: the worker's CORS allows `localhost` only). `VITE_WORKER_URL` points the app at another worker. To issue codes, import the root admin key (`ROOT_ADMIN_KEY` from `.env.local`) in Wallets → This browser → Import…, add the chain `root` (Chains › Open a chain…), add your devices' keys under Your keys on root, then optionally remove the root key. Each key in `me` can then open Chains › Root › Contracts › Onboarding and issue codes.

**Key protection** (plan 37, ADR-0034): the first-run key uses no protection, so a fresh browser opens without a prompt. Since plan 38c (Sign in) no key's reads prompt on load, whatever its protection. Generate in Wallets → This browser is a split button: the main part generates with the shown protection, and ▾ opens a menu (Passkey, Passphrase, Nothing; the current one ticked) whose choice is remembered and generates at once, with no dialog. Import… asks Protect with the same three (Passkey uses WebAuthn PRF and is off without it; Passphrase is the default). A wallet offering one algorithm shows it as a label, and the key list shows each key's protection. Lock forgets every unlocked key; a passkey key then asks for the passkey, a passphrase key for the passphrase, a no-protection key reopens silently. Protection can't be changed afterwards (t-192). Clicking a key in This browser's Keys table opens a drawer (address with Copy, protection, the key groups it's in on the selected chain) with **Delete key**: after a confirm that names its key groups, This browser forgets the key for good (its unlocked signer first). The last key can't be deleted (`This browser needs at least one key.`); deleting "You" makes the first remaining key "You". Other wallets' keys have no drawer.

**Sign in** (plan 38c, ADR-0036): opening the app never asks for a key. A read signed by "You" runs only while "You" is open (a no-protection key always is; a passkey or passphrase key after an unlock, until Lock or 15 idle minutes); otherwise it stops and its place says `Sign in to read <chain>.` with a **Sign in** button, and the app bar shows **Sign in**. Sign in unlocks once (purpose `Sign in`), then the stopped reads, following a deployed chain, and `isIssuer` run again. Actions (submit, install, deploy, create a chain, register or remove a key, grant, revoke) still unlock as part of their click. Local chains' reads don't sign, so they work signed out. Lock (or the idle timeout) brings Sign in back; nothing prompts until the next click. Reads made inside a page (a contract's events, an API, the `?approve` popup's chains) stop the same way and re-run after Sign in. Not yet checked in a browser (t-197).

**Key entries** (plan 38, ADR-0035): creating a chain sets it up with `admins`, `policy` and `keys` (Key Entries) and your key's entry, local chains included. Chains → Contracts → Keys shows the Key entries table: Register key, Edit, Remove. A chain saved before plan 38 says it predates key entries (create a new one); root after `make clear-local` shows Set up this chain (admins only). Adding an unregistered key on a cloud chain asks for two wallet approvals. Sign with follows the policy for contracts it guards (Key Entries). Not yet checked in a browser (t-193).

Try sharing with two browser profiles: in profile A, deploy a chain, open it and under Who has access add profile B's address as Read or Write, then Copy link. In profile B (its own key), open the link (`?chain=<id>`, or Chains › Open a chain…) and click Add; the chain appears under Shared with you. Remove A's grant and B sees "Your key can’t read this chain any more." The shared list is per browser and per key. Read means they can see everything on the chain.

## Contacts

The Contacts section (nav) is a local address book of people and devices, so you give access by name instead of pasting addresses. It is kept in this browser's storage (IndexedDB), not in any chain; it never signs or prompts, only a grant signs.

- **You** is always first (can't be deleted). It lists the keys held in this browser (`held`, each with an editable label), plus keys you add by hand; Copy my keys sits here, and Manage keys in Wallets → This browser opens the **Wallets** section, where each registered wallet lists its keys (named from the selected chain's key groups) and offers Generate and Import… when it can (a popup wallet after Connect). Copy my keys copies `{ "keys": [{ "label", "key" }] }` with your listed keys, then the held ones not already listed.
- **People** and **Devices** (New contact: kind Person or Device) come in two sources. Listed here: add keys by label and a pasted address (`0x` + 40 hex) or uncompressed public key (`0x04` + 128 hex); public keys become addresses, and a key already listed (same address, any case) is refused. From a URL: the contact publishes its keys at a URL and Refresh reads them.
- Key URL format (any static host with CORS): `{ "keys": [{ "label": string, "key": string }] }`, at most 100 entries; any bad entry, a non-JSON body or an HTTP error counts as a failed fetch. Fetching is a plain `fetch` with no credentials and only happens on Save URL or Refresh. A failed fetch keeps the last keys and the list says `Key URL unreachable, using last known keys`.
- **Groups** (New group) are sets of contacts. Deleting a contact removes it from its groups; the groups stay. A contact or group with no usable keys shows why in the list and can't be given access.
- A contact's page shows its groups and `Has access to`: the chains among those you can read where any of its addresses has a role (`Owner`, `Write` or `Read`, best of its addresses, with ` (some keys)` when not every address is covered).
- Access by name: on a chain you own, Who has access has a `Choose a contact or group…` picker with Read or Write; it grants every address the choice resolves to, in one go. The notice reads `Gave <n> keys <Read|Write> access.` plus ` <n> already had it.` and ` <n> failed: <first reason>` when non-zero. Members rows show the contact's name when an address belongs to one (You owns the held keys).

## Contracts as apps (plan 41, ADR-0038)

Contracts is one screen per chain: the installed apps (icon, label, a summary line · the kind), then under an **Available** divider the kinds this chain can install as wireframes with **+ Install**, and **Create your own** last. The toggle shows `All` · `Installed` · `Available` (remembered in this browser); **Marketplace…** sets the marketplace URL. A kind installed once per chain (Policy, Key entries, Profile, Sessions) leaves Available once installed; Key group, Token and HTTP API stay. An entry with an unknown or empty recipe has the Custom look.

Opening an app shows `Contracts / <name>`, its icon and label, and only its own view (Key entries: the keys table, ＋ `Register key`; a Key group: its members table (Name, Key, Wallet, Added; an unregistered name muted) with ＋ `Add key` opening the Add key form in a dialog, no Remove group; an HTTP API: its page; root's Onboarding: its codes); one without a view opens on Read & write. In both, a row opens a **detail drawer** on the right: name, full address and public key (each with Copy), wallet, algorithm, added, the key groups it's in (links to their apps), then `Remove from group` and `Edit name` (when you may write Key entries) for a group member, `Edit` and `Remove` for a Key entry. Escape or ✕ closes it; removing the open key closes it. The ＋ shows disabled with `Sign in to add` while signed out. The gear (⚙) at the upper right opens **Permissions** (the Aliases entry's access; for a contract the chain's policy guards, the key group its write rule names), **Read & write**, **Events**, **ABI**, **Block explorer** (its events, newest first, with the transaction and block), **APIs** (those serving it; Add API installs an HTTP API over it), **Open in Studio** (forks a marketplace or draft source into a new draft; disabled for a built-in, whose source the app doesn't have) and **Uninstall** (`The contract stays on the chain; only its entry goes.`; not offered for `me`, `admins`, `policy`, `keys`, `profile`, `sessions`).

## One app per kind; deep links (plan 41b, ADR-0039)

A kind installed many times per chain is one app named for the kind with a count (`Key groups` · `2 groups`, `Tokens` · `1 token`, `APIs`, a marketplace kind's `<name>s`); entries with an unknown recipe are one `Other contracts` app. It opens on a table of its instances (Name, Address, the kind's summary, `New <kind name>`); a row opens the instance, `Contracts / Key groups / admins`. The gear is on instance views only.

Navigation is in the URL query, so any view can be linked: `s` (`contracts`, `chains`, `wallets`, `contacts`), `on` (chain id), `app` (a collection's kind id such as `key-group`, `market:<id>` for a marketplace kind, a single's alias, `other`; a wallet id; `contact:<id>` / `group:<id>`), `item` (an instance's alias) `panel` (`permissions`, `read`, `events`, `abi`, `explorer`, `apis`) and `sel` (the open drawer's key address, lowercase; opening pushes, closing clears it; a key that isn't there any more is dropped once the rows are read). For example `?s=contracts&on=root&app=key-group&item=admins&panel=events`. Clicks add history entries, so Back and Forward work; a link to a chain, app or item that doesn't exist opens the nearest level that does, once the chain's contracts (and the marketplace index) are read. `chain`, `code`, `approve` and `auto` keep their meanings and are left in the URL.

## The contracts decide (plan 44, ADR-0040)

Who may do what on a chain is the chain's contracts' answer, the same on a local, deployed or shared chain: install (＋, `+ Install`, New key group), Set up this chain, deploy and retry ask the chain's ChainAccess whether "You" is an admin; a new chain's ChainAccess admin is its `admins` key group, so adding a key to `admins` makes it an admin there. A key group's ＋ `Add key` needs a wallet holding a member key; Key entries' ＋ `Register key` one the policy lets write it. An action you can't take (＋, `+ Install`, New key group, the editor's Deploy, the gear's Uninstall, Add API, the chain page's Deploy chain… and Retry) shows disabled with why on hover, never hidden: `Only members of admins can add here.` (or `Only <short key> can add here.` when the admin is one key), `Only members of <group> can change it.`, `Only admins can change key entries.`, and `Sign in to add` while signed out. A failed read says what failed rather than refusing: an admin read's error in place of the reason, a signers read's error with no ＋. `You: Admin` in the chain picker and on the chain page comes from the same read; the chain list shows only the status. Generate and Import in Wallets add a key without switching "You" (the profile menu does that; the first run's key is the one exception, as the only key).

## Contract studio

The loop: make a local chain (Chains › New), open Contracts, + Install a kind (or Create your own), use its app. No cloud needed; a local chain gets its own ChainAccess and Aliases on its first install.

- + Install opens one dialog for every kind: Name on this chain (1-32 of `a-z`, `0-9`, `-`; defaults to the kind id, deduplicated; a kind installed once per chain has its fixed name), the kind's fields or a marketplace contract's constructor inputs, Install. The new app opens.
- Marketplace URL: an `index.json` (format in `examples/market/README.md`). Set it with Marketplace… (remembered in this browser) or with `VITE_MARKET_URL`. A URL that fails or isn't an index shows an error inline; the built-ins stay listed. Try the example: `bunx serve --cors examples/market` and paste `http://localhost:3000/index.json` (any static server that sends CORS headers works).
- Create your own: Blank contract, Fork a marketplace contract (Start from an existing contract's source.) and Your drafts open the editor (Solidity, Compile with errors by line, a contract picker when the file has several, constructor inputs, Save draft, deploy). Drafts are kept in this browser's storage and saved on compile. Import compiled is "Not in this prototype yet".
- Read & write and Events (an app's gear): Read functions (Call), Write functions (Send, which signs a tx) and Events (the latest 20, decoded; "No events yet"). The ABI comes from recompiling the recipe's source; if the source has changed since deploy, or a draft isn't in this browser, Read & write says so and shows no functions.
- The compiler (`@evmb/solc`) loads soljson (~10 MB) from the web app's static files: `publicDir` is `../web/public`, generated by the web build, so build `packages/web` (or generate its statics) before the app serves it. The first compile in a browser is slow (risk R67); built-ins need no compile.

Try the KeyValueStore: install it from the example marketplace, Write `set("a", "1")`, Read `get("a")`, see the `Set` event.

## HTTP APIs

An API serves a contract's data over HTTP routes, to the people you choose. Open an installed app's **APIs** (from its gear): it lists those serving it (No APIs yet), and the chain admin gets **Add API** with a name (default `<contract>-api`, then `-2`, `-3`… when taken) and its routes (blank: every view function at `path = <name>`; for a marketplace contract with a `routes` file, that mapping). The routes are validated as you type. Available also lists **HTTP API** (type API): + Install picks its target from the chain's contracts and names it `<target>-api` until you type a name.

The API page (APIs in a chain's Contracts, or from the card): **Routes**, each with inputs for its function, the full URL, **Copy** and **Try it** (answered locally on a local chain, by the worker on a cloud chain); **Edit routes** (editors) shows the mapping JSON and **Save routes** sends it; **Who can edit** and **Who can call** list roles by name, and the admin adds (address, contact or group) and removes them. Callers need no chain access. Saving routes is a tx, so editors need chain Write (R80).

Routes files: in the editor, the **Routes** tab beside the source holds the draft's mapping, or until edited the default one from the last compile; it is saved with the draft. A marketplace entry's `routes` field (see `examples/market/README.md`) seeds Add API.

Try it: install KeyValueStore locally, Add API, Write `set("a", "1")` twice with different values, Try it on `values/:key`.

Test: `bun test packages/app/test/<file>` one file at a time (Bun can segfault on several, R11). Build: `bun run --cwd packages/app build`.

Known limits (risk R63):
- Two passphrase prompts at once hang the first.
- "Deployed and syncing" is shown even when follow is down.
- `?code=` is lost if no key or workspace exists yet (passphrase cancelled on first run).
- Two tabs opened on first run can each set a different passphrase.

Keys lock after 15 minutes idle, or on Lock in the profile menu (the in-memory signer is dropped).

## Identity and sessions

A site that isn't you can read and write one contract on your chain, with a key of its own, until the session expires or you revoke it (ADR-0027, `docs/superpowers/specs/2026-11-27-sessions-design.md`).

- **Set up identity** (any chain's page, admin; local chains too, ADR-0041): names this device and installs `me`, `profile` and `sessions`, then turns sessions on. Until then the chain behaves as before. A chain created before sessions shows `This chain was created before sessions; create a new chain to use identity.` instead.
- **Your keys on <chain>**: the `me` keys with their names. Add key (a pasted address or public key, plus a name) also makes it a writer and deployer; Remove takes those roles away and keeps at least one key.
- **Sessions** card: each session's site (matched from origins this browser has approved, else "unknown site"), key, grants by contract name, expiry ("expired" when past) and Revoke.
- **Approval page** (`<app>?approve`, opened by a site as a popup, from a click): it posts `{ type: 'evmb:ready' }` to `window.opener` and takes one `evmb:session-request` (v1) from that opener only, recording `event.origin`. It shows the origin, key, what is asked (name, ABI hash) and the ttl. You pick a chain with identity set up, an existing contract whose ABI hash matches (never the chain's `me`, `profile` or `sessions`) or deploy the marketplace entry it names (chosen by default; an existing contract only by a click), read/write, chain-write (on by default) and 1 hour, 1 day, 7 days or 30 days (default: the smallest that covers the ttl, at most 30). Approve deploys if needed, then `approve`s. Replies go only to the recorded origin, never `'*'`; a repeated `id` is ignored. Replies: `evmb:session` `{ id, node, chain, contract, expiry, chainWrite }` (`expiry` in unix seconds), or `evmb:session-refused` `{ id, reason }`, whose reason is only `Refused.` (Refuse clicked) or `Closed without approving.` (popup closed). A failed approval (a revert such as `key belongs to another site`) shows inline on the page and posts nothing; a cancelled passphrase shows nothing and posts nothing, and the form just re-enables. Either way the site hears nothing until you retry, Refuse or close.
- Try it: `make dev-services`, `make app`, `bun examples/welive/serve.ts` (see `examples/welive/README.md`).

## Signed actions and wallets (plans 31 and 32, t-163, t-164)

Add key, Remove (Chain keys card) and Revoke (Sessions card) are signed by a **wallet**, picked per action with **Sign with** (see "Wallets by id" below):

- **This browser**: `localWallet` over the app's own key store. A held key signs as before.
- **Simple wallet**: a popup to a wallet serving `mychain-wallet/1` (`examples/simple-wallet`, `make wallet` on 5181). The popup opens in the click, and the wallet shows its own consent. Closing or reloading it ends the call.

The app asks the wallet for a grant whose scope equals the request exactly; the wallet's key must be one the chain's `me` group lists (`eligible()`), and the signature must be 65 bytes from it. Otherwise the refusal is shown and nothing is sent. The wallet's `WalletError` codes: denied is treated as a cancel and shows nothing; the other codes (unavailable, revoked, out of scope and so on) show plain copy. The app's own key still signs worker requests and transactions, and the approval page (`?approve`) signs with this browser's wallet. The deadline is 1 hour, and the inner call is simulated before you are asked to sign. See ADR-0029 and ADR-0030.

## Wallets by id and the walkthrough (plan 33, t-166)

The app registers wallets by id (`createWallets` in `@mychain/signer`): `this-browser` ("This browser") and `simple-wallet` ("Simple wallet", at `VITE_SIMPLE_WALLET_URL`, default http://localhost:5181). A key's wallet id is stored in KeyGroup's `signingUrl`; an empty one means `this-browser`. **Sign with** (replacing the app-wide wallet setting) lists the wallets that hold a key allowed to sign; **Add key** picks a wallet, then one of its keys. A key recorded under the removed `manual` wallet (ADR-0037) is listed under that id; Add key's pasted address records no wallet. An unknown id is refused with `No wallet "<id>" is set up in this app.`, and a wallet with no key on the chain with `No key on this chain is held by <label>.`; nothing is sent. Root's `me` members can issue and revoke deploy codes through a wallet. Onboarding changed (constructor `(IAllows issuers_, bytes32 salt)`), so use a fresh local deploy: `make clear-local`, then `make dev-services`.

**Walkthroughs** (profile menu, then Walkthroughs; code in `src/walkthrough`) runs a ribbon over the real pages. "Root moves to a wallet" (`root-moves-to-a-wallet`) has six steps, and each step's check reads chain state: import the ROOT key; add this browser's own key to root; add a simple wallet key to root; issue a deploy code signed by the simple wallet; remove the ROOT key, signed by the simple wallet; redeem the code and create a chain. `?auto=5s` presses Next five seconds after a check passes.

Known limits:
- Progress lives only in the page; a reload or Exit restarts the walkthrough, so run it in one go.
- Root must be open in this browser first (Chains, Open a chain, `root`).
- The simple wallet must be running on 5181 (`examples/simple-wallet/README.md`).

## Key groups across wallets (plan 34, t-185)

In a chain's detail, the **Wallets** card lists the registered wallets (Wallet, Id, Keys on this chain); **Show keys** lists the keys the wallet itself holds (a popup wallet opens in the click). The **Key groups** table lists the chain's key groups (Name, Address, Keys, and Wallets as the mix, e.g. `This browser ×1 · Simple wallet ×2`), with **New key group** (a name and a first key from any wallet). Its name opens that group's keys in the Chain keys card, which has a Wallet column, Add key and Remove for any group, and **Remove group** (not for `me`), which unlists it. A group's changes are signed by its own members through the wallet holding their key; writer and deployer roles stay with `me`.

The walkthrough **Key groups across wallets** (`key-groups-across-wallets`, profile menu, then Walkthroughs) has three steps, each checked against chain state: create a group with a This browser key; add a Simple wallet key; remove the This browser key, signed by the simple wallet. Run the simple wallet with `make wallet` (5181).

Known limits:
- Progress lives only in the page; a reload or Exit restarts the walkthrough.
- Creating a group on root needs this browser's key to be root's admin (in root's `me`, e.g. after "Root moves to a wallet", with root opened in this browser); otherwise New key group shows "Only the chain's admin can create key groups."
- Jumping to the Key groups card may not scroll on the first visit.
