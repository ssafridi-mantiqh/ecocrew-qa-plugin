# Goal: every Web Admin module has a real check

Every sidebar module of the Web Admin (`web-admin/src/utils/routes.js`) has at least one read-only `kind: journey` chain that checks something real about it (a list, its detail page and the surface that depends on it agree), and a tester can run it alone with `ecocrew test <module>`. `coverage.md` in each run says how many modules are covered.

## The 14 sidebar areas

| Area | Plugin module(s) |
|---|---|
| Dashboard (All details, Dashboard Map, Service Map) | `dashboard` |
| Admin users (Admins tab, Roles tab) | `admin-users`, `roles` |
| Users (list, user details) | `users` |
| Businesses (Active, Pending, Rejected, pending map, profile) | `businesses` |
| Slots | `slots` |
| Feeds (categories, posts) | `feeds` |
| Impacts | `feeds` |
| Pickup orders (B2C Ongoing, Completed, Cancelled, OCC details) | `orders` |
| B2B pickups | `b2b-orders` |
| Eco store orders | `ecostore` |
| Customer issues (separate portal) | `customer-issues` |
| Warehouse | `warehouses`, `stock`, `managers` |
| Master directory | `cancel-reasons`, `executives`, `drivers`, `ecostore`, `faqs`, `rate-card`, `b2b-rate-card`, `payment-modes`, `ngos`, `configuration`, `drives`, `groups`, `festive-offers`, `cities`, `rzp-ledger` |
| Settlements | `settlements` |

## Tiers

- **T0, page and access:** the page loads, refreshes, has a title, and only the roles allowed see it. These are `kind: audit` chains, run once for the whole site by `ecocrew audit`.
- **T1, list and detail agree:** tabs do not overlap, counts match rows, a row's detail page shows the same values, filters and search narrow correctly. `kind: journey`, read-only. Every T1 check also compares the screen with the API response the page loaded itself (captured with `capturePageApi` in `src/admin/pageapi.mjs`, re-fetched as one large page when the table pages): a list and its detail can agree with each other and both be wrong. When the screen computes a value (a total, a pickup value), mirror web-admin's formula and name the file it comes from.
- **T2, across modules and apps:** a setting changed here shows up where it should (another module, the User, Pickup or Warehouse App). `kind: journey` behind `--with-phone` or `--with-changes`, with cleanup.

A module counts as covered when at least one journey connects it. T0 alone does not count. `drivers` and `b2b-rate-card` are hidden from every admin by web-admin (`HIDDEN_MODULE_KEYS` in `src/utils/constant.js`), so they are not counted (`HIDDEN_MODULES` in `src/chains/load.mjs`); count them again when web-admin shows them.

## Rule for adding a Web Admin check

1. Write the chain YAML with its `kind:` and `connects:` (modules from `MODULES` in `src/chains/load.mjs`; add the module there if the sidebar has a new one).
2. Make sure `WEB_FLOWS` in `src/chains/flows.mjs` selects it (`ecocrew test <module>`).
3. Add it to a step in `data/flows.json` and run `node src/flowsdoc.mjs`.
4. Add a row in `docs/CHAINS.md`, a unit test for its parser, run `npm test`, then run the chain once against a sandbox admin and report what it showed.

Detail pages (routes with `:id`) are reached by clicking a list row, never added to `data/routes.json`: that file lists static routes that audits visit directly.
