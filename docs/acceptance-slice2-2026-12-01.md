# Slice 2 (connected-module chains + network watch) acceptance, 2026-12-01

Environment: Ecocrew sandbox, city Kadapa, super admin and Rayachoti-admin sub-admin, one Android phone. 277 unit tests pass (`npm test`).
Labels: VERIFIED (seen in a live run), UNIT-TESTED (only with fakes), NOT RUN.

## Chains

| Chain | Result | Evidence |
|---|---|---|
| ratecard-to-pickup-app | VERIFIED pass | 72 visible rate-card items match the Pickup App picker; the hidden Papers category is correctly not offered |
| role-to-visible-modules | VERIFIED pass | Rayachoti-admin role predicts exactly the 29 sidebar entries; /admin-users and /eco-feeds/feeds-category show "You have not been granted access" and call no data API |
| payment-modes-to-user-app | VERIFIED pass | active modes Donation + UPI equal the User App payout options; the NGO shown is a visible NGO |
| ratecard-price-to-order-amount | VERIFIED pass | value ₹40 = 5 kg × ₹8 |
| stock-summary-adds-up | VERIFIED pass | stock total ₹1432 = sum of categories |
| role-edit-takes-effect | VERIFIED pass (2026-12-02) | Feeds turned on for Rayachoti-admin, shown in the sub-admin sidebar (34 entries), turned back off; role verified back at 33 entries, no leftovers |
| New executive to login; group slot to User App | NOT BUILT | deferred (create/edit forms not explored) |
| Dashboard numbers after an order | NOT BUILT | deferred |

## Design success criteria

1. Rate-card chain reports a mismatch: **revised.** The expected paper-item mismatch was not a bug (category hidden). The chain passes live; its failure message is UNIT-TESTED.
2. Chains pass or fail with a named link as super admin and sub-admin: PARTIAL. The role chain ran as both personas; the others ran as super admin (plus the phone).
3. A new read-only chain with one YAML file and no code: PARTIAL. True when the verbs exist; chains 2 and 5 each needed new verbs.
4. A deliberately broken chain fails with its explain text: UNIT-TESTED (tests/chains-run.test.mjs), not shown live.
5. A data-changing chain leaves no QA- records after a pass and a forced failure: UNIT-TESTED (cleanup after failure, leftovers report); NOT RUN live.
6. Antigravity trials: NOT RUN (to be run by the tester).

## Network watch (VERIFIED on live runs)

- No 5xx and no failed admin API calls in preflight, role, payment, order or stock runs.
- **Slow dashboard analytics:** `/analysis/top-material-analysis` median about 5.5 s (max 7.8 s), `/analysis/profit-reports-and-stock` max 7.4 s, `/pickup-executive/monthly-report` max 7.3 s, `/analysis/weekly-pickup-analysis` max 7.0 s, `/analysis/get-cancelled-orders` max 6.7 s, `/analysis/slot-analysis` max 6.2 s, `/admin-auth` max 6.6 s. They repeat on every dashboard load.
- Noise handled: a blocked Cloudflare analytics beacon (host listed as known noise), `POST /session/refresh` 401 (expected), requests aborted by navigation.
- Safety: no password, code, token, cookie or authorization value appears in any report, state or network file (scan of every run folder, raw Maestro logs excluded).

## Other things found while testing (OBSERVED)

- Small cash orders show a negative amount received (4 kg Black Plastic: value ₹16, charge ₹-30, received ₹-14; 4 kg Mix plastic: ₹8, ₹-30, ₹-22) and the User App then shows no tip choice.
- NGO list says "Bengaluru" yet a Kadapa customer is offered Project Smile Trust.
- A Pickup Details screen that was already open kept offering Cancel Pickup after assignment (until the app was restarted).
- The sandbox sign-in page timed out once on load (30 s).

## Tool defects found and fixed by live runs

Network recorder durations read 0; the rate-card reader missed table page 2 and expected empty categories; the picker reader read from a scrolled list; the session could not open pages without a city selector; the role tree needs the "+ N more" chip opened; a correct block was misread as a leak; `network.json` was written before its folder existed.

## Added 2026-12-02: dashboard scope chain (KNOWN: feature under development)

Chain `dashboard-scoped-by-city` (new operator `differs`, new chain field `known:`) compares the dashboard's settled B2C totals for
Kadapa and Tirupati. They are identical (recent 46 orders / ₹57,281; year 26,882 orders / ₹76,86,029). The owner confirmed on
2026-12-02 that the dashboard metrics are under development, so this is reported as a **known issue** (does not fail the run; exit 0)
until the `known:` line is removed from the chain.

Evidence behind it (sandbox, VERIFIED): the admin sends `warehouseIds` / `cityId` correctly, but of 14 dashboard endpoints re-sent with
Kadapa's warehouse, Tirupati's warehouse and a bogus warehouse id, 11 returned byte-identical responses
(monthly-order-details-b2c and -b2b, weekly-pickup-analysis, get-cancelled-orders, collection-analysis, monthly-bulk-analysis,
individual-sales-analysis, top-material-analysis, vendor-analysis, profit-reports-and-stock, pickup-expense), `actual-report` varied
with the scope, and `slot-analysis` and `pickup-executive/monthly-report` send no scope parameter. When the dashboard work lands, remove
`known:` and re-run: the chain then becomes a real regression check.

Tool lesson: the dashboard cards fill in one after another (a first read showed 455 orders for the year, the settled page 26,882), so
readers must wait for stable figures; `readDashboardTotals` now requires three identical reads.

## Added 2026-12-02: franchise isolation (VERIFIED finding, owner to classify)

Page sweep as Rayachoti-admin (15 pages): no other city or warehouse name appears anywhere, and the sub-admin never sees more rows than
the super admin sees for Kadapa. (Two pages show fewer rows to the sub-admin: Pickup completed 6 vs 12, Configuration 3 vs 10; not checked
whether that is load timing or HQ-only settings.)

API check (chain `franchise-cannot-read-other-cities`, FAILS repeatably, read-only, no customer data printed): taking the requests the
admin pages send as the Kadapa sub-admin and resending them with another city's warehouse ids returns that city's data:
`/service-pincode/groups/all` (6 groups instead of its own 3), `/order` (89,124 bytes of orders instead of 69,037) and
`/manage-limits-by-date/by-month/12`. Responses are byte-identical to what the super admin gets for the same ids; a nonexistent warehouse id
returns an empty result. So the server filters by whatever the client sends and does not limit by the admin's own city. The admin UI itself
only sends the sub-admin's own ids, so a franchise user would need to craft a request. `/city` also returns the full 11-city list (with ids)
to the sub-admin. Sandbox only. **Owner confirmed 2026-12-02 that API-level scoping is still to come**, so the chain is marked `known:` (reported as a known issue, exit 0) until scoping ships; delete the `known:` line then and it becomes a real security regression check.

Executive form (explored, nothing saved), route `/pickup-executives/add-pickExec`: Full Name, Mobile number, Email, Address,
House no./Building name, State, Pincode, Home City, Working City (dropdown; Kadapa for the sub-admin), Fund Id (UPI ID), Identity proof
(type + upload), Upload Profile Pic, Password; DISCARD / SAVE. No warehouse field.

## Added 2026-12-02: executive chains

- `executive-form-requires-fields` (read-only): VERIFIED pass. Pressing SAVE on the empty add-executive form shows exactly the 10 required-field messages and creates nothing.
- `new-executive-to-login` (changes data): **VERIFIED pass live** (2026-12-02): the Kadapa sub-admin creates `QA-<run>-Executive` through the form, it appears in the list, it signs in to the Pickup App, and the cleanup blocks it (status becomes Inactive, action becomes Unblock). Executives cannot be deleted, so a blocked QA- record stays and the report lists it under "Left behind" (two exist now: QA-save04-Executive from debugging and QA-8916b5-Executive from the passing run; both Inactive).
- Found while building it (OBSERVED, product): **the add-executive form silently ignores SAVE when no ID proof file is attached** (no message, no request), although the file field is not marked required. Block asks "Are you sure want to change the status? No / Yes".
- Found while building it (tool): a create step must verify the save worked (the first run "passed" without creating anything); attach the file, wait ~2 s, then SAVE; the Block confirmation is a popover.
- **Security finding (tool, fixed):** raw Maestro debug logs in `runs/` recorded the customer OTP and the executive and manager passwords in plain text (41 locations). The earlier "secret scan clean" statements covered reports, state and network files only. Fixed: every Maestro flow's debug folder is now scrubbed right after it runs, `ecocrew-qa scrub-runs` cleaned the 144 existing files, and a test requires every flow call to pass the secrets. The throwaway passwords of the two QA executives remain in the logs of their runs (both blocked).

- Form facts: Working City is a disabled field that mirrors the header city (the tool refuses to save if it differs); ID proof is a multi-select with Adhaar card, VoterID, Driving License, Pan card, Passport; profile picture and ID upload are optional.

## Added 2026-12-02 (evening): cross-check of the Antigravity description, and the gaps it exposed

Claims that were not true of the plugin when checked, and what was done:
- "`--url ...` works on any deployed URL": there was no flag. Added `--url <admin> --api <api>` (both required, applied per run only).
- "Data-changing tests are blocked on production URLs by default": there was no guard. Added one (`src/safety.mjs`): a run or chain that changes data refuses any host without a whole word sandbox/staging/stage/test/dev/qa/uat/preview/localhost unless `--allow-production-writes` is given. Unparseable urls count as production.
- "Checks every module's route access": only two URLs were probed. New chain `rbac-every-module-route` probes every sidebar module as the sub-admin: **45 routes (20 allowed, 25 blocked), 0 mismatches** (VERIFIED live).
- "T1 checks: search, filters, pagination": none existed. New chain `list-pages-basics`: **15 list pages, 13 with rows, 7 with a search box, 1 with a second page, 0 problems** (VERIFIED live). Filters and per-module CRUD are still not covered.
- "T0/T1 tiers": not a concept in the tool; the read-only chains are the T0 equivalent, `list-pages-basics` the T1 beginning.
- Not verifiable from our work: the descriptions of the Warehouse App (dismantling, selling to recyclers), the role names "City Ops" and "City Finance", and "PR preview URL" support.

Still true as written: isolated per-persona browser sessions, web-only runs without a phone (chains that need none), QA-<runId>- naming for created records (executive only so far), network and console findings in every report.

## Added 2026-12-02 (night): form checks (VERIFIED live)

Generic guarded check `submit-empty-form`: presses SAVE on an empty form and compares the validation messages; it refuses forms that have no
required-field markers (an empty save could create a blank record) and throws if the page leaves the form. Nothing was created.
Chains: `executive-form-requires-fields` (10 messages), `warehouse-form-requires-fields` (4), `manager-form-requires-fields` (9),
`ngo-form-requires-fields` (7). All pass.
OBSERVED (product, forms mark fields required without checking them): Warehouse marks Landmark/Description, City and State required but shows
no message (City is prefilled); Manager marks Upload profile image and Pincode required but shows no message; the executive form silently
ignores SAVE without an ID proof file. Not checked by this pattern: forms that open as dialogs (role, admin, city, rate card), the outward form
(no required fields, so an empty save could create a record), and FAQ category (blocked even for the super admin). Filters and successful
create/edit flows are still not covered except for the executive.

Role-edit live run notes (2026-12-02): the first attempts failed because the sandbox's roles list had changed (new roles pushed Rayachoti-admin to page 2) and the Roles tab uses a non-antd pager. The reader now types the role name into the Roles search box. Someone else also changed the Rayachoti-admin role between runs (29 sidebar entries earlier, 33 later): the sandbox is shared and changes under the tests.

## Added 2026-12-02 (late): group slot-limit chain (VERIFIED live, one open question)

Chain `group-slot-limit-shows-in-calendar` (changes data, cleans up): adds a one-off override in Groups / Pincodes > Manage by date (QA-<run>-limit, ten days ahead, Evening, limit 5, group Sanjeev Nagar), confirms it is listed, then deletes it and checks the row is gone. Run live three times: add, list and delete all work and the list is empty afterwards (nothing left behind). The group calendar cell (still "limit 20") and the month limits API entry for that day did **not** change after the override: the chain reports that as a known issue (B19) until the owner says whether overrides should show there or apply only at booking. The User App slot screen is not checked (it needs the phone and a deliberate availability change, e.g. limit 0).

## Added 2026-12-02 (late): dialog form checks (VERIFIED live)

Guarded `submit-empty-dialog` (same rules as `submit-empty-form`: refuses dialogs without required-field markers, fails loudly if the dialog closes
after the press, closes the dialog afterwards). Six chains pass live and created nothing: Add City (5 messages), Add rate card category (2),
Add configuration (2), Add executive comment (3), Add admin expense (4), Create pickup expense (5).
Not checked because the dialog shows no required markers (an empty save could create a blank record): Add role, Add cancellation reason, Create
payment mode. Not checked: the Add admin dialog (Admin users > Admins tab), FAQ category (blocked even for super admin), and forms of modules left
out for the franchise model (drivers, eco store, outward). Successful create/edit of these dialogs is not covered.

## Added 2026-12-02 (late): User App slot check (VERIFIED live, open question for the owner)

Chain `group-slot-limit-reaches-user-app` (needs the phone, changes data, cleans up; ran live twice, no leftovers): with a one-off override of limit 0 on the
Evening slot two days ahead, the User App schedule screen shows that slot exactly as before (screenshots compared, state attributes identical), tapping it
still enables 'Select Payout Option', and no notice appears. The admin form accepts a limit of 0. Not tested: whether Confirm Pickup is refused (it would
create an order that has to be cancelled). The chain is marked `known:` until the owner says how limits are meant to behave (bugs B19 and B21).

## Added 2026-12-02 (evening): confirm-order check on a zero-limit slot (VERIFIED, with a correction)

Chain `group-slot-limit-blocks-order`: with the one-off override (Evening, limit 0, two days ahead, group Sanjeev Nagar) the User App **accepted** the
pickup: the flow's own wait for "PICKUP REQUEST PLACED" completed and a push "New order: Shahid - 04 December - Evening Slot" arrived (bug B21). The
test order was cancelled in the app (Cancel Pickup > reason "Change of plans" > Confirm) and the app showed Raise Request again; the admin's Cancelled
list showed nothing (B23, to be rechecked). The override was deleted by the chain (Manage by date list empty).
Correction found on the way: my first versions of the chain reported "refused" twice for wrong reasons (a login that failed before the confirm step, then the
brief success screen already gone when read): a confirm attempt that stops early is now "inconclusive", and the verdict uses the flow's own record of the
success screen. The chain is marked `known:` and warns that every run creates a real order that must be cancelled.
Also seen: a sandbox deployment problem (B22) blocked all sign-ins for about an hour; an Ongoing order for the same customer that this run did not create
(Dec 3, executive sameer, "completed by executive") suggests someone else was testing on the shared sandbox at the same time.

Correction (2026-12-02, owner): the cancelled test order IS visible in Pickup cancelled; bug B23 is withdrawn. My automated check reads the list under the wrong city after a page reload (tool limitation).

## Added 2026-12-02 (night): run-all and breadth smoke

`chains run-all` (read-only chains, no phone): first full run, 19 chains, one report with a per-chain summary: **17 pass, 1 known issue (franchise isolation), 1 fail
(dashboard-scoped-by-city)**. The failure was explained and fixed the same night: the dashboard feature had shipped since the morning (it is now scoped by city:
Kadapa 14 B2C orders in the last 7 days, Tirupati 0 with "No data"), so the chain's `known:` marker was removed and its parser now reads the empty "No data" state;
the chain passes as a real regression check. New breadth chains: `module-pages-smoke` (12 more list pages as super admin, pass) and `list-pages-basics-subadmin`
(the 15 pages the role allows right now, read from the role; 3 skipped). The Rayachoti-admin role changed three times during the day (29, 33, 27 sidebar entries): other
people edit the shared sandbox, so chains read the current role. Still not covered: see README "Not covered yet".
