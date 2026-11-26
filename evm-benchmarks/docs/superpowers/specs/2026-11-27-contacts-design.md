# Contacts and Profile — design

Date: 2026-11-27 · Card: t-151 (next step) · Status: draft for approval

## Intent

Give the Chain workspace app (`@evmb/app`) the prototype's **Contacts** section: an address book of people, devices
and groups with their public keys, plus **You**, a profile for the keys you hold. The point is to stop pasting `0x…`
addresses: a chain's "Who has access" can grant a contact or a group by name, and the access list shows names for
addresses you know.

Contacts live **in this browser only** (Aaron's call). A `Contacts` contract is planned later; this slice puts
storage behind a small interface so that contract can become a second implementation without changing the screens.

## Goals

- A third nav section, `Contacts`, laid out as the prototype (`design/prototype/Prototype.dc.html`, the contacts list,
  `personVm`, `groupVm`, the `newContact` / `newGroup` modals): list sections You / People / Devices / Groups, a
  detail pane per contact or group, `Add contact`, `New group`, and the app bar's `Search contacts`.
- Contacts: create (Person or Device), rename, delete; keys either **Listed here** (label + key, added by hand) or
  **From a URL** (fetched JSON, last good result kept).
- Groups: create, rename, delete, add/remove members; a group's keys are the union of its members' keys.
- **You** (profile): the keys held in this browser appear automatically (marked held); you can label them, add your
  other devices' public keys, generate and import keys here (they stay in the profile menu too), and copy your keys as
  JSON to host so others can add you "From a URL".
- **Access by name**: "Who has access" gains a contact/group picker; picking one grants every address it resolves to
  with the chosen role; access rows show the contact name for known addresses.
- A contact's `access to N chains` counts chains whose access this app has already read (no extra signed reads).

## Non-goals

- Syncing contacts across devices, or any server/contract storage (later, via the Contacts contract).
- Encrypting to contacts' keys (keeping full public keys makes it possible later; nothing uses them now).
- Revoking by group as one action beyond revoking each address (Remove stays per address row).
- Onboarding-code integration with contacts (the prototype's issue form picks a contact; not in this slice).

## Anti-goals

- A passphrase prompt just from opening Contacts. Nothing on these screens signs or makes signed reads except an
  explicit grant.
- Contacts silently changing who has access: editing a contact's keys never changes a chain; only a grant does.
- A key URL being trusted beyond its keys: its JSON is data, validated, never executed or rendered as HTML.

## Constraints

- Follow the prototype's layout and copy faithfully, including its validation copy:
  - `Give the contact a name.`, `There’s already a contact called “<name>”.`
  - `Give the group a name.`, `There’s already a group called “<name>”.`
  - `Add a label so you can tell keys apart.`, `Paste a public key.`, `A key can’t contain spaces.`,
    `That key is already listed.`
  - `You can’t delete yourself.`
  - list problems: `No public keys yet`, `No keys fetched from the URL yet`, `Key URL unreachable, using last known keys`
  - `No keys yet, so this contact can’t be given access.`, `No keys from the URL yet, so this contact can’t be given access.`
  - modal copy: `New contact` / `A person or a device you might give access to.` / `Create contact`;
    `New group` / `Give a set of contacts access in one go.` / `Create group`.
- Same browser database as chains (`evmb-workspace`), new store(s) via a version bump, with the `onblocked` /
  `onversionchange` handling plan 26 added.
- Chains grant **addresses** (`ChainAccess`); roles stay `read` / `write` as in `AccessSection`.

## Approaches

- **A. Contacts page first, stored in this browser (chosen).** Build the screens on a `ContactsStore` interface with an
  IndexedDB implementation; a Contacts contract later becomes another implementation. Usable now, and using it shows
  what the contract must hold.
- **B. Indexer + Contacts contract first, then the page.** Avoids throwaway storage, but blocks on the undesigned
  indexer and guesses the contract's shape before the screens exist. Also: a contract is readable by everyone with
  read access to its chain, so it suits a team directory more than a private address book — a local store stays useful
  even after it lands.

## Design

### Keys

A key entry is `{ id, label, key, addedAt }` where `key` is either an address (`0x` + 40 hex) or an uncompressed
public key (`0x04` + 128 hex) — the prototype shows public keys, chains grant addresses. Validation adds to the
prototype's `checkKey`: anything that isn't one of those two forms → `That isn’t an address or a public key.`
(builder may adjust wording). A public key's address is derived (viem `publicKeyToAddress`) whenever access is
computed; the key itself is kept.

### Storage (`@evmb/workspace`)

```ts
type Contact = { id: string; kind: 'self' | 'person' | 'device'; name: string; color: string;
  source: 'manual' | 'url'; keys: KeyEntry[]; url: string; urlKeys: KeyEntry[]; fetchedAt?: number; fetchError?: string }
type Group = { id: string; name: string; color: string; members: string[] }
interface ContactsStore { load(): Promise<{ contacts: Contact[]; groups: Group[] }>; saveContact(c): Promise<void>;
  removeContact(id): Promise<void>; saveGroup(g): Promise<void>; removeGroup(id): Promise<void> }
```

IndexedDB `evmb-workspace` v3 adds stores `contacts` and `groups`; a memory implementation for tests. Deleting a
contact removes it from every group. The `self` contact (id `me`) is created on first load and can't be deleted. Its
**held** keys aren't stored: they're the key store's addresses, shown with a `held` mark and an editable label (labels
for held addresses are stored on the self contact). Contacts are shared by all keys on this browser (not per `me`).

Pure helpers (with the prototype's names): `effectiveKeys`, `resolve(ref)` → `{ name, keys(addresses), problems }`,
`groupsOf`, `checkContactName`, `checkGroupName`, `checkKey`, `checkDeleteContact`, `nameFor(address)`.

### Key URLs

`From a URL` fetches the URL (plain `fetch`, no credentials) expecting JSON
`{ "keys": [{ "label": string, "key": string }] }`; every entry is validated as above, bad entries rejected with the
whole fetch reported as an error. Success replaces `urlKeys` and sets `fetchedAt`; failure keeps the last `urlKeys`
and sets `fetchError`. Fetch runs when the URL is saved and on `Fetch now`; not on a timer. "Copy my keys" on You
produces exactly this JSON from your effective keys plus held addresses.

### App

- Nav gains `Contacts` (count = contacts), first, as in the prototype; the app bar search filters the list by name.
- List pane: sections You / People / Devices / Groups with the prototype's rows (initials avatar in the contact's
  colour, round for people, square for devices and groups; `YOU` tag; key count; first problem in amber).
- Contact detail: big avatar, kind label (`You (your own keys)` for self), name field + Save, Delete (not for self),
  summary `<n> keys[ from a URL] · <n> groups · access to <n> chains`, Groups card (chips + `Choose a group…` select),
  Public keys card with the `Listed here | From a URL` segment, key rows (label, mono key shortened, `Added <ago>` or
  `From URL`, remove), the add-key form; URL mode shows the URL field, Save, `Fetch now`, and the fetch status line.
- You also shows `Generate key`, `Import key…` and `Copy my keys`.
- Group detail: name + Save, Delete, members list with remove, add-member select, summary
  `<n> members · <n> keys`, access list.
- `Who has access` (chain detail): a `Contact or group` picker next to the address field; picking resolves to its
  addresses and grants each (serially, one prompt) with the chosen role; an empty resolution shows the contact's
  problem copy and grants nothing. Member rows show `<name>` with the short address under it when known.
- **Granting several addresses (my call).** A new `Workspace.grantMany(id, addresses, role)` reads `access(id)` once,
  then skips, without error, every address that already has that role or better (the admin, a writer, or a reader
  when granting read); a reader granted `write` is upgraded, as `grant` already allows. It sends the rest one by one
  and carries on past a failure, returning `{ granted, skipped, failed: { address, reason }[] }`. The notice says
  `Gave <n> keys <role> access.` plus `<n> already had it.` / `<n> failed: <first reason>` when non-zero. "You" is
  in the picker like any contact; your admin key is simply skipped.
- **What "has access" means for a contact or group (my call).** A chain counts for a contact or group when at least
  one of its addresses is the admin or a member. Its role label is the best role among those addresses (`Owner` for
  the admin, then `Write`, then `Read`), with ` (some keys)` appended when not every address is covered.
- **Has access to card (my call, follows the prototype).** Contact and group details both get the prototype's
  `Has access to` card: chain name, role label, click opens that chain in Chains; `No chains yet` when empty.
- Access data: the app keeps the `AccessView`s it has already loaded (per chain, per `me`, in memory) — chain id,
  name, admin and members with roles — and derives the counts and the card from those; chains it hasn't read yet
  don't appear (no signed reads from Contacts).

## Risks

- A key URL can change under you; access already granted from old keys stays until revoked (the app doesn't
  re-grant or revoke on refetch).
- Contacts aren't backed up or synced; clearing site data loses them (same as chains today).
- A group grant is N transactions; a failure part-way leaves some members granted — report which.

## Verifying

Unit tests for the helpers and both stores; render tests per screen as the app does today; a browser check: add a
person with a pasted key, a device from a served JSON URL, a group of both, grant the group on a deployed chain, see
names in Who has access.

## Left to the builder

Colour assignment for new contacts (cycle the prototype palette), ids, exact layout of the picker in Who has access,
the address-vs-public-key error wording, and whether `Fetch now` debounces.
