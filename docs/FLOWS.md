# Ecocrew flows and the checks that cover them

Generated from `data/flows.json` by `node src/flowsdoc.mjs`. Do not edit by hand: edit the JSON and regenerate (a test fails when they differ).
Read `docs/SYSTEM.md` first for the four surfaces, roles and modules.

## Franchise city set-up (Flowchart A)

`city-setup`. HQ creates a city, a franchise admin runs it. A city becomes bookable only when slots, warehouse and group are active, the group has a polygon and slot limits above zero.

Run: `ecocrew test --id <check>`

1. **HQ creates the city** (cities)
   - Rule: A city needs a name and valid coordinates; search radius and similar numbers must be positive.
   - Chains: `city-dialog-requires-fields`, `city-coordinates-reject-blank`, `numeric-fields-known-defects`, `city-list-matches-selector`
2. **Roles and the franchise admin** (roles, admin-users)
   - Rule: A role's accessible modules decide the sidebar and routes; a franchise admin sees only their own city and warehouse.
   - Chains: `role-crud-persists`, `role-edit-takes-effect`, `role-to-visible-modules`, `rbac-every-module-route`, `franchise-cannot-read-other-cities`, `dashboard-scoped-by-city`, `dashboard-hq-sections`, `dashboard-matches-role-access`, `admin-users-match-roles`, `customer-issues-handoff`, `two-admins-edit-same-record`
3. **Warehouse and its manager** (warehouses, managers)
   - Rule: Each city has at least one active warehouse with a manager who logs in to the Warehouse App.
   - Chains: `warehouse-form-requires-fields`, `manager-form-requires-fields`, `manager-appears-in-warehouse-and-blocks`
4. **Pickup executives and drivers** (executives, pickup-app)
   - Rule: A new executive can sign in to the Pickup App. Executives cannot be deleted, only blocked.
   - Chains: `executive-form-requires-fields`, `executive-comment-crud`, `executive-comment-dialog-requires-fields`, `new-executive-to-login`, `generic-new-executive-to-login`, `executive-block-changes-list-state`
5. **Rate card** (rate-card, pickup-app, orders)
   - Rule: Material prices set here are what the Pickup App offers and what an order amount is built from.
   - Chains: `ratecard-category-dialog-requires-fields`, `ratecard-price-to-order-amount`, `ratecard-to-pickup-app`
6. **Group, polygon and slot limits** (groups, orders, user-app)
   - Rule: A group's polygon and slot limits decide which slots the User App offers; limit 0 or a full slot closes it.
   - Chains: `group-slot-limit-shows-in-calendar`, `group-slot-limit-reaches-user-app`, `group-slot-limit-blocks-order`
7. **Serviceability on the User App** (groups, user-app)
   - Rule: Open: slots active, warehouse active, group active with polygon and limits above zero. Closed by group off, a hole, limit 0 or full.
   - Chains: `serviceability-served-pincodes`, `serviceability-user-app-matches-map`
8. **Payment modes, NGOs, configuration** (payment-modes, ngos, configuration, user-app)
   - Rule: Payment modes and NGOs set here are the choices the apps show; Configuration switches such as the B2C pickup charge change app screens.
   - Chains: `payment-modes-to-user-app`, `master-lists-match-api`, `payment-mode-off-reaches-user-app`, `ngo-form-requires-fields`, `configuration-dialog-requires-fields`, `configuration-entries-well-formed`, `ngo-directory-matches-payments`

## B2C order lifecycle (Flowchart B, customer side)

`b2c-order`. Placed, assigned, on route, arrived, in progress, weighed, paid, closed. Driven end to end by one command that touches the User App, the Web Admin and the Pickup App.

Run: `ecocrew order b2c`

1. **Customer books a pickup** (user-app, groups)
   - Rule: Needs a served pincode and an open slot; one open order blocks the next on purpose.
   - Covered by: `ecocrew order b2c`
2. **Admin assigns an executive** (orders, executives, cancel-reasons)
   - Rule: The order's group and city come from its address pincode.
   - Chains: `pickup-cancel-reasons-valid`, `pickup-cancel-reason-crud`
   - Covered by: `ecocrew order b2c`
3. **Executive collects, weighs and closes** (pickup-app, rate-card)
   - Rule: Payout mode follows the customer's last mode (Cash, UPI, Donation); the charges sheet shows only when B2C pickup charge is Active.
   - Covered by: `ecocrew order b2c`
4. **Admin shows the closed order with the right amounts** (orders, dashboard)
   - Rule: Admin received amount, material value and the User App total must agree.
   - Chains: `dashboard-scoped-by-city`, `dashboard-widgets-match-api`, `dashboard-filters-apply`, `b2c-lists-consistent`
   - Covered by: `ecocrew order b2c`

## B2B pickups

`b2b-order`. A business registers in the User App, the admin approves it, it places a pickup, an executive collects it, and the admin lists agree. Order steps run with `run b2b`; the list checks are chains.

Run: `ecocrew order b2b`

1. **Customer registers a business** (user-app)
   - Rule: Name, city, UPI ID, photo and address are required; the app thanks the customer and shows the details.
   - Covered by: `ecocrew order b2b`
2. **Admin approves it under Businesses** (businesses)
   - Rule: A new business waits under Pending and moves to Active once verified.
   - Covered by: `ecocrew order b2b`
3. **Business places a one-time pickup** (user-app)
   - Rule: Switch Profile to the business, Raise Request, date, slot, payment; one open order per business.
   - Covered by: `ecocrew order b2b`
4. **Admin assigns an executive** (b2b-orders, executives)
   - Rule: Cancel and edit are offered before assignment and gone after.
   - Covered by: `ecocrew order b2b`
5. **Executive collects and closes** (pickup-app, rate-card)
   - Rule: Business pickups use the business rate card; the admin shows the closed order with the amount and payment mode chosen.
   - Covered by: `ecocrew order b2b`
6. **Status tabs and rows** (b2b-orders)
   - Rule: A row sits in exactly one status tab; its detail page shows the same customer, status and slot.
   - Chains: `b2b-lists-consistent`, `b2b-detail-matches-list`, `b2b-search-by-mobile`

## Eco store orders and master data

`ecostore`. Eco store products, cancel reasons and orders.

Run: `ecocrew test --id <check>`

1. **Products and cancel reasons** (ecostore, cancel-reasons)
   - Rule: No duplicate active products; discounted price not above price; cancel reasons non-empty and unique.
   - Chains: `ecostore-master-data-well-formed`, `ecostore-master-filters-and-details`, `ecostore-cancel-reasons-valid`, `ecostore-cancel-reason-crud`
2. **Order tabs and details** (ecostore)
   - Rule: Tabs are consistent and a row's detail matches the list.
   - Chains: `ecostore-orders-tabs-consistent`, `ecostore-order-details-match-list`

## Warehouse stock, inward, outward (Flowchart B, warehouse side)

`warehouse-stock`. Reached warehouse, unloaded, finalized, stock, dismantle, outward sale, dashboard profit. The Warehouse App mirrors the admin pages.

Run: `ecocrew test --id <check>`

1. **Inward** (warehouses, stock)
   - Rule: Inward list rows agree with their details.
   - Chains: `warehouse-inward-matches-details`
2. **Stock and dismantle** (warehouses, stock, warehouse-app)
   - Rule: Stock rows add up to the totals; the Warehouse App shows the same stock as the admin.
   - Chains: `stock-summary-adds-up`, `warehouse-stock-detail-adds-up`, `warehouse-dismantled-popup`, `warehouse-app-stock-matches-admin`
3. **Outward sales and client balance** (warehouses, stock)
   - Rule: Outward rows agree with their details; a client's balance equals billed minus paid.
   - Chains: `warehouse-outward-matches-details`, `outward-client-balance-adds-up`
4. **Drivers and fleet** (warehouses)
   - Rule: Fleet overview counts match the vehicle list.
   - Chains: `fleet-overview-matches-vehicles`

## Settlements and expenses

`settlements`. Money out: pickup, warehouse and admin expenses, NGO payments, referrals.

Run: `ecocrew test --id <check>`

1. **Expense lists and add forms** (settlements)
   - Rule: Totals equal the sum of the rows; amounts are valid numbers; add forms require their fields.
   - Chains: `settlements-pickup-expenses-add-up`, `settlements-expense-details-match`, `settlements-warehouse-expenses-reachable`, `settlements-admin-expenses-add-up`, `admin-expense-dialog-requires-fields`, `pickup-expense-dialog-requires-fields`
2. **NGO payments and referrals** (settlements, ngos)
   - Rule: NGO totals add up; referral totals match their rows.
   - Chains: `settlements-ngo-payments-add-up`, `settlements-referrals-well-formed`
3. **Razorpay ledgers** (rzp-ledger, settlements)
   - Rule: Each city account's balance is its credits less its debits, the same on the list and on its page.
   - Chains: `rzp-ledger-balances-add-up`

## Customers, businesses and app content

`customers-content`. The admin's view of the people and content the apps show: users and their pickups, businesses, slots, feeds and impacts. Each list is checked against the API the page loads.

Run: `ecocrew test --id <check>`

1. **Users and their details** (users)
   - Rule: The Users cards equal /user/kpi; the table shows the API page; a user's details page shows the same user and their pickups as /user/pickUp.
   - Chains: `users-detail-matches-list`
2. **Businesses by status** (businesses)
   - Rule: Active lists approved, Pending pending, Rejected failed businesses of the selected city; a business is in one tab only; its profile is the same business.
   - Chains: `businesses-tabs-and-profile`
3. **Master time slots** (slots, groups)
   - Rule: Each slot has a start before its end and shows those times (showFrom/showTo) to the apps; active labels and priorities are unique; date overrides name active slots.
   - Chains: `slots-master-well-formed`
4. **Eco feeds** (feeds)
   - Rule: The cards equal the API totals; category post counts add up to all posts; each category holds as many posts as it says, all its own, each with text and an image.
   - Chains: `feeds-categories-and-posts`
5. **Drives** (drives, groups)
   - Rule: A drive has a name, starts on or before it ends and belongs to a group that is not deleted.
   - Chains: `drives-well-formed`
6. **Festive offers** (festive-offers)
   - Rule: An offer's status follows its dates; an active offer pays a cashback above 0 and not above its order value, and active offers do not overlap at the same priority.
   - Chains: `festive-offers-well-formed`
7. **FAQs** (faqs)
   - Rule: Every FAQ has a question and an answer in a listed category; no question or category label repeats; the FAQ form offers every active category.
   - Chains: `faqs-and-categories-consistent`, `faq-category-crud`

## Checks that apply to every module

`cross-cutting`. Smoke, lists, filters, forms, navigation, resilience, accessibility, exports.

Run: `ecocrew test all`

1. **Pages load and lists behave** (dashboard)
   - Rule: Every module page opens; lists search and filter.
   - Chains: `module-pages-smoke`, `list-pages-basics`, `list-pages-basics-subadmin`, `generic-list-filters`, `generic-search-probes`, `generic-dashboard-exports`, `generic-navigation`
2. **Forms reject bad input** (cities, configuration, groups, settlements, rate-card, ecostore)
   - Rule: Required fields and numeric fields refuse blank or invalid values.
   - Chains: `generic-field-validation`, `numeric-fields-reject-invalid`
3. **Resilience and accessibility** (dashboard)
   - Rule: Refresh, API failure and session expiry are handled; basic accessibility holds.
   - Chains: `generic-refresh-safe`, `generic-api-failure-handled`, `generic-session-expiry`, `generic-a11y-basics`
