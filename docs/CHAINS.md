# Chain catalogue

Generated from `chains/*.yaml` (regenerate by hand when you add a chain). `ecocrew list <module>` and `ecocrew list --map` show the same live.

Each chain has a `kind`. **75 are journeys** (follow one change across screens, apps or modules; run by `ecocrew test <module>`). **16 are audits** (crawl pages; run by `ecocrew audit`): `city-coordinates-reject-blank`, `generic-a11y-basics`, `generic-api-failure-handled`, `generic-dashboard-exports`, `generic-field-validation`, `generic-list-filters`, `generic-navigation`, `generic-refresh-safe`, `generic-search-probes`, `generic-session-expiry`, `list-pages-basics`, `list-pages-basics-subadmin`, `module-pages-smoke`, `numeric-fields-known-defects`, `numeric-fields-reject-invalid`, `rbac-every-module-route`.

**Totals: 91 chains.** 72 are read-only and need no phone (`ecocrew test all` and `ecocrew audit`); 4 are read-only and use the phone (`--with-phone`); 15 change data (`--with-changes`), of which 5 also use the phone. 9 chains use the phone in all.

| Chain | What it checks | Modules | Needs |
|---|---|---|---|
| `admin-expense-dialog-requires-fields` | The Add admin expense dialog asks for its required fields | settlements | read-only, as superAdmin |
| `b2b-lists-consistent` | B2B pickup lists (Ongoing, Completed, Cancelled) agree with each other and with their slot badges | b2b-orders | read-only, as superAdmin |
| `b2b-detail-matches-list` | A B2B pickup row opens a details page with the same customer, date, slot and executive | b2b-orders | read-only, as superAdmin |
| `b2b-search-by-mobile` | Searching a customer's mobile in the B2B list returns exactly that customer's orders | b2b-orders | read-only, as superAdmin |
| `b2c-lists-consistent` | B2C pickup lists (Ongoing, Completed, Cancelled), every slot and order of the city from /order: right statuses, no order in two lists, counts and slot badges equal the rows, tables show their API page, an Ongoing order's OCC page shows its customer and slot | orders | read-only, as superAdmin; verb `check-b2c-orders` |
| `city-list-matches-selector` | The City list and the header city selector offer the same cities, none blank or repeated | cities, dashboard | read-only, as superAdmin; verbs `read-city-list`, `read-city-selector`, `check-city-list` |
| `city-dialog-requires-fields` | The Add City dialog asks for its required fields | cities | read-only, as superAdmin |
| `configuration-dialog-requires-fields` | The Add configuration dialog asks for its required fields | configuration | read-only, as superAdmin |
| `configuration-entries-well-formed` | Configuration for the city: pickup charge slabs start at 0 and run on without gaps, active app versions are x.y.z, the payout percentage is 0-100, tips, cashback and points are numbers, names unique, and the table shows the API page | configuration | read-only, as superAdmin; verb `check-configuration` |
| `customer-issues-handoff` | The Customer issues sidebar link opens the Customer Support app signed in (the five CS sub-lists are not covered: they need a CS login) | customer-issues, roles | read-only, as superAdmin, KNOWN ISSUE |
| `dashboard-scoped-by-city` | Dashboard B2C totals differ between two cities | dashboard, cities, orders | read-only, as superAdmin |
| `dashboard-hq-sections` | The full dashboard shows the HQ-only sections (Area-wise analysis tab, Monthly New Users, Cashback referral) and the shared figures | dashboard | read-only, as superAdmin; verb `check-dashboard-sections` |
| `dashboard-matches-role-access` | The sub-admin's dashboard shows exactly the sections its role's Dashboard access (All or Franchise) allows | dashboard, roles | read-only, as superAdmin + subAdmin; verb `check-dashboard-sections` |
| `dashboard-widgets-match-api` | Every dashboard widget (cells, Total rows, summary pills, "No data") shows what its own API answered, every card of the five KPI tabs equals its API field, the Area-wise table matches, and each widget request carries the selected city | dashboard, cities | read-only, as superAdmin; verb `check-dashboard-widgets` |
| `dashboard-filters-apply` | Choosing a warehouse, then the previous month or year, on every dashboard widget makes it ask its API for that and show the answer (needs a city with two or more warehouses for the first part; date ranges and search boxes are not covered) | dashboard | read-only, as superAdmin; verb `check-dashboard-filters` |
| `admin-users-match-roles` | Every admin holds only roles that exist on the Roles tab, has a name, a unique email and a role, and the Admins table shows the API's rows, role names and Block state | admin-users, roles | read-only, as superAdmin; verb `check-admin-users` |
| `users-detail-matches-list` | Users cards equal /user/kpi, the table shows the API page (name, email, Blocked), and two users' details pages show the same user and the pickups /user/pickUp returns | users | read-only, as superAdmin; verb `check-users` |
| `businesses-tabs-and-profile` | Active, Pending and Rejected businesses hold only their API status (approved, pending, failed), none in two tabs or deleted, tables show the API pages, and an active business's profile is the same business | businesses | read-only, as superAdmin; verb `check-businesses` |
| `slots-master-well-formed` | Master time slots start before they end, show the same times to the apps (showFrom/showTo), have unique active labels and priorities; the Slots page lists them; Manage By Date overrides name active slots | slots, groups | read-only, as superAdmin; verb `check-slots` |
| `feeds-categories-and-posts` | Feeds cards equal the API totals, category post counts add up to all posts, the table shows the API, and every category's posts API holds its count of posts, each of that category with text and an image | feeds | read-only, as superAdmin; verb `check-feeds` |
| `drives-well-formed` | Drives of every city have a name, start on or before they end, a group that is not deleted, and are not deleted; the Drives table and a drive's page show the API's drives | drives, groups | read-only, as superAdmin; verb `check-drives` |
| `festive-offers-well-formed` | Every festive offer's status follows its dates; active offers have cashback above 0 and not above the order value and do not overlap at one priority; the table shows the API page (IST dates, values, ON/OFF) | festive-offers | read-only, as superAdmin; verb `check-festive-offers` |
| `faqs-and-categories-consistent` | Every FAQ has a question and an answer in a listed category, no question or category label repeats, the FAQ form offers every active category, and both tables show their API pages | faqs | read-only, as superAdmin; verb `check-faqs` |
| `faq-category-crud` | An FAQ category can be added, renamed and deleted (Categories tab) | faqs | CHANGES DATA temporarily, as superAdmin; cleanup deletes it; verbs `add-master-record`, `edit-master-record`, `delete-master-record`, `find-master-record`, `remove-master-record` |
| `rzp-ledger-balances-add-up` | Every Razorpay ledger's balance is its credits less its debits and equals the list; the list table and one ledger page show the API | rzp-ledger, settlements | read-only, as superAdmin; verb `check-rzp-ledgers` |
| `master-lists-match-api` | NGOs, NGO payments, Payment modes, Cities, Rate card categories, Pickup executives, Warehouses and Warehouse managers: each table's first page equals the API answer it loaded | ngos, payment-modes, cities, rate-card, settlements, executives, warehouses, managers | read-only, as superAdmin; verb `check-lists-against-api` |
| `executive-comment-dialog-requires-fields` | The Add executive comment dialog asks for its required fields | executives | read-only, as superAdmin |
| `executive-form-requires-fields` | The add-executive form asks for every required field | executives | read-only, as superAdmin |
| `franchise-cannot-read-other-cities` | A franchise sub-admin cannot read another city's data by sending its warehouse ids | roles, orders, groups, warehouses, cities | read-only, as superAdmin + subAdmin, KNOWN ISSUE |
| `serviceability-served-pincodes` | The served pincode list is well formed and includes the QA customer's pincode | groups, user-app | read-only, as superAdmin |
| `serviceability-user-app-matches-map` | The User App accepts an address inside a group area and refuses one outside every group ("AREA NOT SERVICEABLE"); needs `serviceability.inside/outside` in the config | groups, user-app | phone (customer), as superAdmin |
| `ecostore-orders-tabs-consistent` | Eco store orders tabs hold only their own status, match the API's rows and total, share no order, and the pager covers the total; skipped when every tab is empty | ecostore | read-only, as superAdmin |
| `ecostore-order-details-match-list` | The first two orders of each Eco store tab open a details page matching the list row (customer, mobile, product, quantity, executive, status, progress bar, cancellation reason) | ecostore | read-only, as superAdmin |
| `ecostore-cancel-reasons-valid` | Cancel eco store Admin and User reasons exist, have no blank, deleted or duplicate entry, and the table matches the API | ecostore, cancel-reasons | read-only, as superAdmin |
| `ecostore-cancel-reason-crud` | An eco store admin cancellation reason can be added, renamed and deleted | cancel-reasons, ecostore | CHANGES DATA temporarily, as superAdmin; cleanup deletes it; verbs `*-master-record` |
| `pickup-cancel-reasons-valid` | Cancel Pickup orders Admin and User reasons exist, have no blank, deleted or duplicate entry, one is active, and the table matches the API | cancel-reasons, orders | read-only, as superAdmin; verb `check-pickup-cancel-reasons` |
| `pickup-cancel-reason-crud` | A pickup admin cancellation reason can be added, renamed and deleted | cancel-reasons, orders | CHANGES DATA temporarily, as superAdmin; cleanup deletes it; verbs `*-master-record` |
| `ecostore-master-data-well-formed` | Master directory > Eco store: KPI, category and brand counts add up to the products, names present and unique, prices valid (discounted not above price), categories and brands exist, no two active twins, tables match the API; KNOWN: four real product defects | ecostore | read-only, as superAdmin, KNOWN ISSUE |
| `ecostore-master-filters-and-details` | Eco store search and the Active/Inactive filter narrow the lists (API and screen); a product's edit form (never saved) and a brand's page match the list row and API | ecostore | read-only, as superAdmin |
| `numeric-fields-reject-invalid` | Numeric fields (coordinates, radius, limits, expense amounts, rate card prices, Eco store product prices) refuse negative, letters, blank, whitespace, huge and out-of-range values; Save never pressed, writes aborted | cities, configuration, groups, settlements, rate-card, ecostore | read-only, as superAdmin |
| `numeric-fields-known-defects` | The invalid numbers seen accepted with no message (city search radius, configuration EcoPoints, slot limit, expense amounts) | cities, configuration, groups, settlements | read-only, as superAdmin, KNOWN ISSUE |
| `city-coordinates-reject-blank` | Add City latitude and longitude refuse blank, whitespace and letters (letters accepted; the reported blank case was not reproduced at the field level) | cities | read-only, as superAdmin, KNOWN ISSUE |
| `two-admins-edit-same-record` | superAdmin and subAdmin save edits to one QA executive comment one after the other: no crash and no silent loss of the first edit; observed behaviour goes into the run notes | executives, roles | changes data, as superAdmin + subAdmin |
| `generic-a11y-basics` | Inputs are labelled and Tab moves through the page | dashboard | read-only, as superAdmin |
| `generic-api-failure-handled` | Pages cope when the API fails | dashboard | read-only, as superAdmin |
| `generic-dashboard-exports` | Dashboard exports download and match what the page shows | dashboard, orders | read-only, as superAdmin |
| `generic-field-validation` | Required fields reject whitespace and cleared values | cities, settlements, rate-card, ngos, managers, warehouses, executives | read-only, as superAdmin |
| `generic-list-filters` | List-page filters narrow the list and keep the page working | orders, executives, settlements, groups | read-only, as superAdmin |
| `generic-navigation` | Titles, sidebar highlight and Back/Forward work | dashboard | read-only, as superAdmin |
| `generic-refresh-safe` | Every page the admin shows survives a refresh | dashboard | read-only, as superAdmin |
| `generic-search-probes` | List-page search copes with awkward terms | dashboard | read-only, as superAdmin |
| `generic-session-expiry` | An expired session sends the person to sign-in | dashboard | read-only, as superAdmin |
| `group-slot-limit-blocks-order` | A group slot limit of 0 stops the order being confirmed | groups, user-app, orders | phone, changes data, as superAdmin, KNOWN ISSUE |
| `group-slot-limit-reaches-user-app` | A group slot limit of 0 changes the slot in the User App | groups, user-app, orders | phone, changes data, as superAdmin, KNOWN ISSUE |
| `group-slot-limit-shows-in-calendar` | A one-off group slot limit shows in the group calendar and can be removed | groups, orders | changes data, as superAdmin, KNOWN ISSUE |
| `list-pages-basics-subadmin` | The sub-admin's allowed list pages load and behave | roles, orders, executives, groups, rate-card, payment-modes, ngos | read-only, as superAdmin + subAdmin |
| `list-pages-basics` | Main list pages show their rows, page and search work | orders, executives, groups, rate-card, payment-modes, ngos, dashboard | read-only, as superAdmin |
| `manager-form-requires-fields` | The add-manager form asks for its required fields | managers | read-only, as superAdmin |
| `module-pages-smoke` | Remaining list pages load and behave (super admin) | orders, warehouses, managers, cities, settlements, payment-modes, dashboard | read-only, as superAdmin |
| `executive-block-changes-list-state` | A new executive shows what was typed (name, mobile, email, status) in the list, and Block changes the row | executives | changes data, as superAdmin; verbs `check-created-executive-row`, `read-created-executive-state` |
| `generic-new-executive-to-login` | A new executive (added by the Super Admin) appears in the list and can sign in to the Pickup App | executives, pickup-app | phone, changes data, as superAdmin |
| `new-executive-to-login` | A new executive appears in the list and can sign in to the Pickup App | executives, pickup-app | phone, changes data, as subAdmin |
| `ngo-directory-matches-payments` | Every visible NGO is in NGO payments with the same mobile and email, and no payment row is unknown | ngos, settlements | read-only, as superAdmin; verbs `read-ngo-names`, `read-ngo-payment-names`, `check-ngo-contacts-agree` |
| `ngo-form-requires-fields` | The create-NGO form asks for its required fields | ngos | read-only, as superAdmin |
| `payment-modes-to-user-app` | Active payment modes and visible NGOs are what the customer is offered | payment-modes, ngos, user-app | phone, read-only, as superAdmin |
| `pickup-expense-dialog-requires-fields` | The Create pickup expense dialog asks for its required fields | settlements | read-only, as superAdmin |
| `ratecard-category-dialog-requires-fields` | The Add rate card category dialog asks for its required fields | rate-card | read-only, as superAdmin |
| `ratecard-price-to-order-amount` | Order value equals quantity times the rate-card price | rate-card, orders | read-only, as superAdmin |
| `ratecard-to-pickup-app` | Rate card items are the items an executive can pick | rate-card, pickup-app | phone, read-only, as superAdmin |
| `rbac-every-module-route` | The sub-admin reaches exactly the modules its role allows, by URL | roles, dashboard | read-only, as superAdmin + subAdmin |
| `role-edit-takes-effect` | A role edit shows up in the sub-admin's sidebar | roles, dashboard | changes data, as superAdmin + subAdmin |
| `role-to-visible-modules` | Role modules match the sub-admin's sidebar and hidden modules stay blocked | roles, dashboard | read-only, as superAdmin + subAdmin |
| `settlements-admin-expenses-add-up` | Admin expenses month totals equal the listed rows and every row is in its month | settlements | read-only, as superAdmin |
| `settlements-ngo-payments-add-up` | NGO payments Pending figure equals the listed NGOs and each row adds up | settlements | read-only, as superAdmin |
| `settlements-pickup-expenses-add-up` | Pickup expenses totals equal the listed rows and date filters narrow them consistently | settlements | read-only, as superAdmin |
| `settlements-expense-details-match` | Pickup expense list rows equal the page API; a few expenses per status open details that match the row, their API and the allowed buttons | settlements | read-only, as superAdmin; verb `check-pickup-expense-details` |
| `settlements-referrals-well-formed` | Referral lists have valid amounts and dates and no repeated entries | settlements | read-only, as superAdmin |
| `settlements-warehouse-expenses-reachable` | Warehouse expenses opens from its sidebar link | settlements | read-only, as superAdmin, KNOWN ISSUE |
| `stock-summary-adds-up` | Warehouse stock total equals the sum of its categories | warehouses, stock | read-only, as superAdmin |
| `warehouse-app-stock-matches-admin` | The Warehouse App stock summary matches the admin's warehouse stock | warehouses, stock, warehouse-app | read-only, phone (manager) |
| `warehouse-form-requires-fields` | The add-warehouse form asks for its required fields | warehouses | read-only, as superAdmin |
| `manager-appears-in-warehouse-and-blocks` | A new manager shows in the Manager tab and on its warehouse, and Block changes the row | managers, warehouses | changes data, as superAdmin |
| `payment-mode-off-reaches-user-app` | Switching a payment mode OFF removes it from the User App's payout options (and cleanup switches it back ON) | payment-modes, user-app | changes data, phone (customer), as superAdmin; verbs `turn-off-payment-mode`, `restore-payment-mode` |
| `executive-comment-crud` | An executive comment can be added, edited and deleted | executives | changes data, as superAdmin |
| `role-crud-persists` | A role can be added, edited and deleted, and the edit is saved | roles | changes data, as superAdmin |
| `fleet-overview-matches-vehicles` | Fleet overview counts match the vehicle list, the Status filter narrows it and a vehicle opens its detail | warehouses | read-only, as superAdmin; verb `check-fleet` |
| `outward-client-balance-adds-up` | Outward client list agrees with the detail page and the balance sheet adds up | warehouses | read-only, as superAdmin; verb `check-outward-clients` |
| `warehouse-dismantled-popup` | Warehouse dismantled list is well formed and each row's popup lists its products | warehouses, stock | read-only, as superAdmin; verb `check-warehouse-dismantled` |
| `warehouse-inward-matches-details` | Warehouse inward list agrees with its details pages and the Type filter narrows it | warehouses, stock | read-only, as superAdmin; verb `check-warehouse-inward` |
| `warehouse-outward-matches-details` | Warehouse outward (individual and bulked) agrees with its details pages and vendor search narrows it | warehouses, stock | read-only, as superAdmin; verb `check-warehouse-outward` |
| `warehouse-stock-detail-adds-up` | Warehouse stock: in-house is inward minus outward, categories add up to the total, products add up per category | warehouses, stock | read-only, as superAdmin; verb `check-warehouse-stock` |

## Chain inputs (`inputs:`)

A chain that needs a value from the tester (a city, a group, an order, an executive, ...) declares it under `inputs:`, and its steps name it as `{{input.<id>}}`. `ecocrew intake` asks these questions before a run and saves the answers as `runs/<runId>/inputs.json`; `--set id=value` and `--inputs <runId>` give them on the command line. 18 chains declare inputs today (`city`, `comparisonCity`, `group`, `visiblePaths`).

```yaml
inputs:
  - id: city
    kind: city
    question: Which city should the dashboard checks use?
    default: { from: city }        # city.name in the config, else the city the admin header shows
  - id: comparisonCity
    kind: city
    question: Which other city should it compare with?
    default: { from: comparisonCity }
    filter: { not: city }          # never the same city twice
```

- `id`: a word, used as `{{input.<id>}}`. The older short names `{{city}}`, `{{comparisonCity}}`, `{{group}}` and `{{visiblePaths}}` still work and mean `{{input.<same id>}}`; they must be declared too.
- `kind`: what the answer must look like, and where its live choices come from. Live choices (what the admin lists now, read-only from the page's own API): `city`, `group` (from the groups on the city's orders; any name may still be typed), `role`, `executive` (active ones, mobile shown by its last 4 digits), `order-id` (newest first; no customer name or mobile). Checked shapes only: `warehouse`, `mobile`, `material`, `weight` (kg, above 0), `date` (YYYY-MM-DD), `slot`, `executive-comment`, `payment-mode`, `number`, `text`, `paths` (comma list, each starting with `/`). `city`, `role`, `executive` and `order-id` must be one of the live choices when they could be read.
- `question`: asked as written, one at a time.
- `default`: a literal of the kind, or `{ from: city | comparisonCity | group | visiblePaths }` (the config value, else what the live admin shows, as before). Enter keeps it. With no default the input must be answered; if nobody did, the run stops at an input gate.
- `filter`: `{ not: <other input> }` drops the value another input already holds; `order-id` also takes `{ status: Ongoing | Completed | Cancelled }`.
- `ask: false`: not asked unless given with `--set` (the default is used); it needs a default.

`chains/` is checked when loaded: every placeholder is declared, every declaration is used, defaults fit their kind, and the same id is the same kind in every chain (one run, one value per id). A given `city` is also the run's city, so every admin step is switched to it. The report lists the inputs the run used under **Inputs**, and a bug's steps to reproduce name them (mobiles masked) with `--inputs <runId>`.

## Chains marked as known issues

A failing check in these is reported as a known issue and does not fail the run.

- `generic-api-failure-handled`: OBSERVED 2026-12-03 with every API call answered 500, all 10 pages tried render blank with no app shell and no error message; owner decision 2026-12-03 to treat as a known issue until the admin shows an error state
- `franchise-cannot-read-other-cities`: API-level city scoping is not in place yet (owner, 2026-12-02), so a franchise admin can still read other cities through the API
- `group-slot-limit-blocks-order`: VERIFIED 2026-12-02 the app confirms a pickup for a slot with limit 0 (order placed, then cancelled by hand); owner to say whether limit 0 means no limit or limits are not enforced. every run of this chain creates a real order, which the cleanup cancels from the admin panel
- `group-slot-limit-reaches-user-app`: OBSERVED 2026-12-02 a zero-limit Evening slot looks and behaves like any other in the User App (selectable, payout option enabled, no notice); owner to say whether the limit is enforced only when the order is confirmed
- `group-slot-limit-shows-in-calendar`: OBSERVED 2026-12-02 the group calendar and the month limits API did not change after a one-off override (Evening, limit 5); owner to say whether overrides should show there or only apply at booking
- `settlements-warehouse-expenses-reachable`: OBSERVED 2026-12-03 the Warehouse expenses sidebar link is a path with a pasted error message (bug B05 in the QA team's bug sheet, open), so the page shows "not been granted access"; remove the known marker once the route is fixed
