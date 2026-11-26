# Contacts and Profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Contacts section in @evmb/app — people, devices, groups and You (profile) with labelled keys, stored in this browser — and giving chain access by contact or group.

**Architecture:** Pure contact helpers and a `grantMany` live in `@evmb/workspace`; contacts and groups are two new IndexedDB stores behind `WorkspaceStorage` (v3) with Workspace methods over them. The app adds a `contacts` section (list, contact/group detail, modals), an in-memory cache of the `AccessView`s it has read, and a contact/group picker in Who has access.

**Tech Stack:** TypeScript, React 18, Bun test, viem (`isAddress`, `publicKeyToAddress`, `getAddress`), IndexedDB.

**Spec:** `docs/superpowers/specs/2026-11-27-contacts-design.md` (read it; it is binding). Layout and copy source: `design/prototype/Prototype.dc.html` — the contacts list (`contactRow`, `section('You'|'People'|'Devices'|'Groups')`), `personVm`, `groupVm`, the `newContact` / `newGroup` modals, `resolve`, `accessOf`, `checkContactName`/`checkGroupName`/`checkKey`/`checkDeleteContact`. Read-only; never commit `design/`.

## Global Constraints

- Copy (exact): `Give the contact a name.` · `There’s already a contact called “<name>”.` · `Give the group a name.` · `There’s already a group called “<name>”.` · `Add a label so you can tell keys apart.` · `Paste a public key.` · `A key can’t contain spaces.` · `That key is already listed.` · `That isn’t an address or a public key.` · `You can’t delete yourself.`
- List problems (exact): `No public keys yet` · `No keys fetched from the URL yet` · `Key URL unreachable, using last known keys`; detail: `No keys yet, so this contact can’t be given access.` · `No keys from the URL yet, so this contact can’t be given access.`
- Modals (exact): `New contact` / `A person or a device you might give access to.` / `Create contact` (kinds `Person`, `Device`); `New group` / `Give a set of contacts access in one go.` / `Create group`.
- Detail copy (exact): `You (your own keys)` · `Listed here` · `From a URL` · `Fetch now` · `Choose a group…` · `Not in any groups` · `Has access to` · `No chains yet` · `Add contact` · `New group` · `Add key` · `Search contacts` · `Generate key` · `Import key…` · `Copy my keys` · `held`.
- Fetch status (exact, from `personVm`): `Add the URL where this contact publishes their public keys.` · `Not fetched yet.` · `Couldn’t reach this URL <ago>. Using the last keys it returned.` · `Fetched <ago> · <n keys> found`.
- Grant notice (exact): `Gave <n> keys <Read|Write> access.` then, when non-zero, ` <n> already had it.` and ` <n> failed: <first reason>`.
- Role label for a contact/group on a chain: best of `Owner` (admin) > `Write` > `Read`, plus ` (some keys)` when not every address is covered.
- A key is an address (`0x` + 40 hex) or an uncompressed public key (`0x04` + 128 hex); public keys map to addresses with viem `publicKeyToAddress`. Compare addresses case-insensitively.
- Key URL JSON (exact): `{ "keys": [{ "label": string, "key": string }] }`; fetched with plain `fetch` (no credentials), only on Save URL / `Fetch now`.
- No signed reads or prompts from the Contacts section; only a grant signs.
- IndexedDB `evmb-workspace` version 3 adds stores `contacts` and `groups` (keyPath `id`), keeping plan 26's `onblocked`/`onversionchange` handling.
- App tests run per file (`cd packages/app && bun test test/<file>`); never the whole suite at once. Don't start servers on 5173, 5174, 8080, 3025.
- Commits: `git add` new files, then `git commit --only -m "<msg>" -- <paths>`; message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `design/`, `.env.*`, the root `package.json`, `relay/`, `_site/`, `docs/adr/card.json`, `docs/schedule/card.json`.

## Review Focus

1. A pasted key with surrounding whitespace, mixed case, or a public key for an address already listed → trimmed, compared case-insensitively by derived address, refused as `That key is already listed.` (Task 1 test).
2. A key URL returning HTML, a 404, an entry with a bad key, or a huge list → fetch error, last `urlKeys` kept, nothing rendered as HTML (Task 2 test; cap at 100 entries → error).
3. Deleting a contact who is in groups → removed from every group, groups stay (Task 2 test).
4. A group grant where some addresses already have access and one send fails → skipped/granted/failed counted, the rest still sent (Task 3 test).
5. Two keys held in this browser plus a URL-sourced You → You's effective addresses include held ones exactly once (Task 1 test).

---

### Task 1: Workspace — contact model and helpers

**Files:**
- Create: `packages/workspace/src/contacts.ts`, `packages/workspace/test/contacts.test.ts`
- Modify: `packages/workspace/src/index.ts` (export it)

**Interfaces — Produces:**
```ts
export type KeyEntry = { id: string; label: string; key: string; addedAt: number }
export type Contact = { id: string; kind: 'self' | 'person' | 'device'; name: string; color: string
  source: 'manual' | 'url'; keys: KeyEntry[]; url: string; urlKeys: KeyEntry[]; fetchedAt?: number; fetchError?: string
  heldLabels?: Record<string, string> }                 // self only: lowercase address → label
export type Group = { id: string; name: string; color: string; members: string[] }
export type Ref = { kind: 'contact' | 'group'; id: string }
export type Resolved = { name: string; addresses: Address[]; problems: string[] }
export const SELF_ID = 'me'
export const keyAddress: (key: string) => Address | undefined       // address or 0x04 public key → checksummed address
export const effectiveKeys: (c: Contact) => KeyEntry[]              // url source → urlKeys, else keys
export function resolve(ref: Ref, contacts: Contact[], groups: Group[], held: Address[]): Resolved // self adds held; addresses deduped (lowercase), checksummed
export const groupsOf: (id: string, groups: Group[]) => Group[]
export function checkContactName(contacts: Contact[], name: string, exceptId?: string): string | undefined
export function checkGroupName(groups: Group[], name: string, exceptId?: string): string | undefined
export function checkKey(c: Contact, label: string, key: string, held?: Address[]): string | undefined
export function checkDeleteContact(id: string): string | undefined
export function parseKeyList(json: unknown, now: number): KeyEntry[]  // throws 'bad key list'; ≤ 100 entries
export function keyListJson(entries: { label: string; key: string }[]): string // the exact JSON shape, 2-space indent
export function nameFor(address: string, contacts: Contact[], held: Address[]): string | undefined
```
Problems as the prototype's `resolve` (Global Constraints copy); a group's problems are `<member>: <first problem lowercased>` plus `Group has no members`. Names compare trimmed, case-insensitive. `checkKey` order: label, key, spaces, form, duplicate (by derived address across the contact's keys and, for self, held).

- [ ] Step 1: Tests in `contacts.test.ts`: each copy string from `checkContactName`/`checkGroupName`/`checkKey`/`checkDeleteContact('me')`; `keyAddress` for an address, a public key (use a viem `privateKeyToAccount(...).publicKey`), and junk → undefined; Review Focus 1 (whitespace + uppercase + public key of a listed address → `That key is already listed.`); `resolve` for a manual contact, a url contact with `fetchError` (both problems in order), an empty contact, a group of both (union, deduped), Review Focus 5 (self with two held + url keys, held once each); `parseKeyList` accepts the exact shape, rejects `{}`, a bad key, 101 entries; `keyListJson` round-trips through `parseKeyList`; `nameFor` finds a contact by public-key-derived address and by held address (self → its name).
- [ ] Step 2: Run `cd packages/workspace && bun test test/contacts.test.ts` — FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: PASS.
- [ ] Step 5: Commit `feat(workspace): contact model and helpers (t-151)`.

### Task 2: Workspace — contacts storage, Workspace methods, key URL fetch

**Files:**
- Modify: `packages/workspace/src/storage.ts`, `packages/workspace/src/workspace.ts`, `packages/workspace/src/index.ts`
- Create: `packages/workspace/test/contacts-store.test.ts`

**Interfaces — Consumes:** Task 1 types and `parseKeyList`, `SELF_ID`.
**Produces:**
```ts
// WorkspaceStorage gains
loadContacts(): Promise<Contact[]>; saveContact(c: Contact): Promise<void>; removeContact(id: string): Promise<void>
loadGroups(): Promise<Group[]>; saveGroup(g: Group): Promise<void>; removeGroup(id: string): Promise<void>
// Workspace gains
contacts(): Promise<{ contacts: Contact[]; groups: Group[] }>   // creates the self contact (name 'You', kind 'self') on first call
saveContact(c: Omit<Contact, 'id' | 'color'> & { id?: string; color?: string }): Promise<Contact> // new: id + palette colour
removeContact(id: string): Promise<void>                       // refuses `You can’t delete yourself.`; removes from all groups
saveGroup(g: Omit<Group, 'id' | 'color'> & { id?: string; color?: string }): Promise<Group>
removeGroup(id: string): Promise<void>
fetchKeys(id: string, f?: typeof fetch): Promise<Contact>      // url source: success → urlKeys, fetchedAt, no fetchError; failure → keeps urlKeys, sets fetchedAt + fetchError (message)
```
IndexedDB bumps to version 3 creating `contacts` and `groups` if missing; Memory implementation mirrors it. Palette: the prototype's contact colours, cycled. A non-OK response, non-JSON, or `parseKeyList` throw is a fetch failure.

- [ ] Step 1: Tests (MemoryWorkspaceStorage via the existing harness): first `contacts()` has exactly one `self` contact named `You`, a second call doesn't add another; save/rename/list a person; `removeContact('me')` rejects with the copy; Review Focus 3 (delete a member of two groups → both groups lose it, still exist); `fetchKeys` with a stub fetch: OK JSON → urlKeys + fetchedAt; then a 404 → previous urlKeys kept, `fetchError` set; then HTML body → failure; a bad key entry → failure (Review Focus 2). Extend `storage.test.ts`'s IndexedDB-shaped test if it exercises versions (keep its v2 behaviours green).
- [ ] Step 2: FAIL. Step 3: implement. Step 4: `cd packages/workspace && bun test` all PASS.
- [ ] Step 5: Commit `feat(workspace): contacts and groups storage, key URL fetch (t-151)`.

### Task 3: Workspace — grantMany

**Files:**
- Modify: `packages/workspace/src/workspace.ts`
- Create: `packages/workspace/test/grant-many.test.ts`

**Interfaces — Produces:**
```ts
export type GrantResult = { granted: Address[]; skipped: Address[]; failed: { address: Address; reason: string }[] }
grantMany(id: string, addresses: Address[], role: 'read' | 'write'): Promise<GrantResult>
```
Reads `access(id)` once; skips the admin, writers, and readers when `role === 'read'`; upgrades readers on `write`; sends the rest through the same path as `grant` one by one (same `serial`/lock), recording each failure's message and carrying on. Duplicate addresses (case-insensitive) count once.

- [ ] Step 1: Tests on a deployed chain where me is admin (patterns from `access.test.ts`): `[admin, bob, bob-uppercase, carol(reader)]` with `write` → granted `[bob, carol]`, skipped `[admin]`; then `read` for `[bob, dave]` → skipped bob, granted dave; Review Focus 4: stub one send to throw once → that address in `failed` with the reason, the following address still granted.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: workspace suite PASS.
- [ ] Step 5: Commit `feat(workspace): grant several addresses at once (t-151)`.

### Task 4: App — Contacts section, list and modals

**Files:**
- Create: `packages/app/src/contacts/ContactsList.tsx`, `packages/app/src/contacts/NewContactModal.tsx`, `packages/app/src/contacts/NewGroupModal.tsx`, `packages/app/src/contacts/view.ts`, `packages/app/test/contacts.test.tsx`
- Modify: `packages/app/src/shell/Nav.tsx` (`Section` gains `'contacts'`, first, label `Contacts`, count = contacts), `packages/app/src/shell/AppBar.tsx` (a `Search contacts` field shown in the contacts section), `packages/app/src/App.tsx` (contacts state loaded from `ws.contacts()`, section, selection `{ kind: 'contact' | 'group'; id }`), `packages/app/src/theme.ts` (a contacts icon if missing, from the prototype)

**Interfaces — Consumes:** Tasks 1–2. **Produces:** `view.ts` `contactRows(contacts, groups, held, query)` → sections `{ title: 'You'|'People'|'Devices'|'Groups'; empty: string; rows: { ref: Ref; name; initials; color; round: boolean; tag?: 'YOU'; count: number; problem?: string }[] }[]` (empty copy `Not found`, `No people yet`, `No devices yet`, `No groups yet`); `initials(name)` as the prototype's.

- [ ] Step 1: Tests: sections in order with the prototype's rows (You row tagged `YOU`, count = resolved addresses including held, a url contact with `fetchError` shows `Key URL unreachable, using last known keys`, group count = members); the query filters by name; the Nav renders `Contacts` first with its count; NewContactModal shows its title/intro/kinds/confirm and `Give the contact a name.` for blank; NewGroupModal likewise.
- [ ] Step 2: FAIL. Step 3: implement (layout per the prototype's contacts list pane). Step 4: PASS per file; `bun run build`.
- [ ] Step 5: Commit `feat(app): contacts section, list and new contact/group (t-151)`.

### Task 5: App — contact detail, You (profile), group detail

**Files:**
- Create: `packages/app/src/contacts/ContactDetail.tsx`, `packages/app/src/contacts/GroupDetail.tsx`, `packages/app/test/contact-detail.test.tsx`
- Modify: `packages/app/src/App.tsx`, `packages/app/src/contacts/view.ts`

**Interfaces — Consumes:** Tasks 1–2, Task 4's selection. `Has access to` rows come in as a prop `access: { chainId: string; name: string; role: string }[] | undefined` (Task 6 fills it; until then `[]`).

Contact detail per `personVm`: avatar, kind label, name + Save, Delete (not self), summary `<n keys>[ from a URL] · <n groups> · access to <n chains>`, Groups card, Public keys card with the source segment, key rows (`Added <ago>` / `From URL`), add-key form, URL field + Save + `Fetch now` + fetch status line, `Has access to` card. You also: held keys first with the `held` mark and an editable label (stored in `heldLabels`), no remove on held rows; `Generate key` and `Import key…` (same handlers as the profile menu); `Copy my keys` (clipboard, `keyListJson` of effective keys + held, notice on copy). Group detail per `groupVm`: name + Save, Delete, members with remove, add-member select, summary `<n members> · <n keys>`, `Has access to`.

- [ ] Step 1: Tests: a person with two keys renders labels, shortened keys, `Added` text, `Listed here`/`From a URL`; a url contact shows the URL field, `Fetch now`, and each fetch status copy (empty url, never fetched, error, fetched); the empty-keys copy for both sources; You shows `You (your own keys)`, held rows marked `held` without remove, no Delete, and `Generate key`/`Import key…`/`Copy my keys`; `Has access to` with `[]` shows `No chains yet`; group detail lists members and the summary.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS per file; `bun run build`.
- [ ] Step 5: Commit `feat(app): contact, profile and group detail (t-151)`.

### Task 6: App — access by name

**Files:**
- Create: `packages/app/src/contacts/access.ts`, `packages/app/test/contact-access.test.tsx`
- Modify: `packages/app/src/App.tsx` (keep every loaded `AccessView` in a `Map<chainId, { name; view }>` per `ws`; feed Task 5's `access` props), `packages/app/src/chains/AccessSection.tsx` (a `Contact or group` picker beside the address field; member rows show the contact name with the short address beneath), `packages/app/src/chains/ChainDetail.tsx` (pass contacts through)

**Interfaces — Produces:**
```ts
accessOf(ref: Ref, views: Map<string, { name: string; view: AccessView }>, contacts: Contact[], groups: Group[], held: Address[]): { chainId: string; name: string; role: string }[]
grantNotice(r: GrantResult, role: 'read' | 'write'): string     // the exact Grant notice copy
```
Picking a contact/group calls `ws.grantMany(id, resolve(...).addresses, role)`; an empty resolution shows the resolved problem and sends nothing; the access view is re-read after. Clicking a `Has access to` row opens that chain in Chains.

- [ ] Step 1: Tests: `accessOf` — admin address → `Owner`; one of two keys a writer → `Write (some keys)`; a group whose members are both readers → `Read`; chains not in the map absent; `grantNotice` for `{granted:2,skipped:1,failed:[1 reason x]}` → `Gave 2 keys Write access. 1 already had it. 1 failed: x`; AccessSection renders the picker and a member row named `Priya Shah` with its short address.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS per file (re-run access.test.tsx too); `bun run build`.
- [ ] Step 5: Commit `feat(app): give access by contact or group (t-151)`.

### Task 7: Docs, risks, board

- [ ] Step 1: `packages/app/README.md` (Contacts, You, key URLs, Copy my keys, access by name) and `packages/workspace/README.md` (contacts API, `grantMany`, storage v3).
- [ ] Step 2: Risks in `docs/risks/risks.md` (next free numbers): key URL changes don't revoke granted access; contacts not backed up/synced; a group grant can partly fail. Board `docs/board/board.md`: a t-151 child card for Contacts in Doing with an unticked browser check (add a person by pasted key, a device from a served key URL, a group of both, grant the group on a deployed chain, names in Who has access). Regenerate: `node_modules/.bin/agile card|badge docs/board/board.md docs/board`, `node_modules/.bin/risk-register card|badge docs/risks/risks.md docs/risks`.
- [ ] Step 3: Commit `docs: contacts — READMEs, risks, board (t-151)`.
