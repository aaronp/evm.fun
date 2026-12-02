# Aliases as an app — design (short)

Date: 2026-12-01 · Status: approved (Aaron: "looks good", option 1) · Plan 51

## Intent

Aaron: "see 'Aliases' in our Contracts, with a custom table UI, and … use it to support an edit function so we can
change the icon, name, etc on our contracts."

## Goals

- **Aliases lists itself.** Every chain's bootstrap (ChainAccess, then Aliases) also registers Aliases in itself:
  alias `aliases`, recipe `builtin:aliases`, params `[<ChainAccess>]`, access = its ChainAccess. So it is an ordinary
  installed contract: a card in the grid, the gear panels, its own label and icon. `aliases` joins the kept names
  (no Uninstall).
- **Its app opens on a table** of every installed contract in display order: Icon, Name (label), Alias, Kind, Address,
  Position. Selecting a row opens a drawer: Label, Icon (the type icons), Move up / Move down (within that table),
  a link to the contract's app, Uninstall (refused for kept names). Chain admins edit; others see the controls disabled
  with the reason (plan 44). Reuses plan 42's `setMeta`, `move`, `labelOf`, `iconOf`.
- Docs: ADR-0047; architecture; READMEs. A fresh local deploy is needed (bootstrap changed); chains made before keep
  working without the card.

## Non-goals

- ChainAccess as an app; editing params, recipes or access from the table.

## Approaches

- **A. Self-register at bootstrap (chosen by Aaron).** Uniform: Aliases is just another listed contract.
- **B. An app-side card for the chain's inventory.** No contract change, works on old chains, but a special case.

## Claude's calls

- The drawer's Move up / Move down move within the Aliases table (every contract in order), not the grid.
