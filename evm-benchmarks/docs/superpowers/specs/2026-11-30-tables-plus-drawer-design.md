# Tables with ＋ and a detail drawer — design (short)

Date: 2026-11-30 · Status: approved (Aaron) · Plan 43b · Follows the apps design (plans 41, 41b, 43a)

## Intent

Aaron: collection tables need a round **＋** to create (e.g. a new key group), and a key group's keys should be a
table too, with **＋** to add a key and a **detail drawer** for the selected key, rather than stacked rows and an
inline form.

## Goals

- **One table pattern** for collection tables (Key groups, Tokens, APIs, Other contracts), a key group's members, and
  Key entries:
  - A round **＋** at the top right of the table's card, with an accessible name and tooltip saying what it does
    (`New key group`, `New token`, `New HTTP API`, `Add key`, `Register key`). It replaces the text action under the
    table, and shows only when the action is allowed.
  - Clicking a row opens a **detail drawer** on the right (collections keep opening the instance view instead).
- **Key group members** become a table: Name, Key, Wallet, Added. Unregistered names are muted.
  - **＋** opens the Add key form in a dialog: name, wallet, key or pasted address, Sign with. This is today's form,
    moved.
  - **Drawer** for a key:
    - its name, full address with copy, public key when known (with copy), wallet, algorithm, added;
    - the key groups it's in, as links;
    - **Remove from group**, and **Edit name** when the user may write Key entries.
- **Key entries** use the same drawer: Edit (name, wallet) and Remove move from inline row buttons into it.
- **Deep link:** the URL gains `sel=<address>` for the selected row; Back closes the drawer (push on open).
- **The missing ＋:** `canInstall` on a cloud chain is a signed read, so while signed out (plan 38c) it fails and the
  action hides. It re-checks after Sign in. While signed out the ＋ shows disabled with the tooltip `Sign in to add`
  (Claude's call).

## Non-goals

- Changing what the actions do (workspace calls stay as they are).
- Drawers for collection rows: a collection row opens its instance.

## Approaches

- **A. A shared `Table` with an optional `onAdd` (＋) and `onSelect` (drawer), plus one `Drawer` component (chosen).**
  One pattern, reused.
- **B. Per-view buttons and panels.** Repeats the one-off UIs Aaron asked to consolidate.
