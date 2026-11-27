# welive.here

Local test page that plays an external site asking for a session.

1. `make app` (Chain app on 5174) and a chain with an `open-kv` contract.
2. `bun examples/welive/serve.ts` then open http://localhost:5180 (`MYCHAIN_URL` overrides the app URL).
3. Connect (approve in the popup), then Set and Get using only the page's own key (kept in localStorage; test page only).
