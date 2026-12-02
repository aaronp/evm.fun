# Contracts: drag to reorder, pin to the nav, more icons, colour and fill — design (short)

Date: 2026-12-01 · Status: approved (Aaron: "yes", Lucide included) · Plan 52

## Intent

Aaron, on the Aliases app: "drag handles to reorder contracts", "a toggle to 'show in nav bar'", "a lot more filterable
icons, and a choice of color / fill style", and "the entries in the table should be links to the actual contracts".

## Goals

- **Drag to reorder** in the Aliases table: a ⋮⋮ handle per row (native HTML5 drag and drop). Dropping writes the new
  order as positions in one block, only the ones that changed (`ws.reorder(id, names)`). The drawer keeps Move up/down.
- **Show in nav bar**: a drawer toggle stored in the alias meta (`nav: true`). Pinned contracts of the selected chain
  appear in the left nav under Contracts, with their icon and label, linking to the contract's app. Per chain.
- **Icons**: a searchable picker over Lucide (`lucide`, ISC) in the drawer, loaded on demand; the meta stores the Lucide
  name. The built-in type icons stay the default. **Colour**: a palette of the app's tints (indigo, blue, green, amber,
  red, pink, teal, grey). **Fill style**: tinted (today's look), solid, outline. One `ContractIcon` renders every
  contract icon (grid card, app title, Aliases table and drawer, nav pins).
- **Table links**: each row's Name links to the contract itself; the row still opens the drawer.
- Meta stays in Aliases (plan 42): `{ label?, icon?, color?, style?, nav?, position? }`; no contract change, no fresh
  deploy. Chains without `metas()` offer none of this.
- Docs: ADR-0048; READMEs (workspace, app).

## Non-goals

- Drag and drop on the Contracts grid; per-device nav pins.

## Claude's calls

- `icon` values: a built-in type id (as today) or `lucide:<name>`; anything unknown shows the kind's icon.
- The Lucide set is fetched by the picker, and by `ContractIcon` only for contracts that use a Lucide icon.
