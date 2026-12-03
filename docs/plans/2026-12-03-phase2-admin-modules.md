# Phase 2: the rest of the Web Admin, for the tester release

**Goal:** every Web Admin module a tester can open has at least one chain that checks something real about it (not only "the page loads"), and the plugin is ready to hand to testers.

**Spec:** `AGENTS.md` (principles and conventions) and `docs/CHAINS.md` (chain catalogue). There is no separate spec; rulings made here are provisional.

**Already covered (do not redo):** page smoke, list basics, filters, form validation, role access (`rbac-every-module-route`), rate card, payment modes, NGOs, executives, managers, warehouses stock summary, group slot limits, serviceability (admin list and User App), the full B2C order flow (`ecocrew-qa run b2c`). `ecocrew-qa chains map` shows what each module has today.

## Global constraints (bind every task)

- Read `AGENTS.md` first. Node 24 ESM, no build step, no new dependencies.
- Live state over recorded state: never hardcode a city, group, warehouse, name or id; read them from the admin.
- A chain that does not apply (no data to check) is `NotApplicable`/skipped with the reason, never a failure. A chain must pass on a healthy environment and fail on a real defect: do not write a check that cannot fail.
- Read-only by default. If a chain must change data, it declares `mutates: true`, cleans up in `cleanup:`, and never creates executives or managers (they cannot be deleted).
- Secrets: never write a password, OTP or token into any file, test, log or commit message. Use the saved sessions in `sessions/` through `openSession` (`src/admin/session.mjs`); if a session has expired, stop and report NEEDS_CONTEXT instead of asking for a password.
- Live checks run against the QA environment in `ecocrew.qa.config.json` (admin `https://ecocrew-admin.mantiqh.in`, city Kadapa). Do not touch the phone, place orders or run `run b2c`.
- Every new verb gets a row in `docs/CHAINS.md` (a test enforces it); every pure parser gets a unit test in `tests/`. `npm test` must be green (currently 556 tests).
- Commit each task on the current branch with a Conventional Commit message ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push, merge or open a PR.
- Report honestly: for each new chain, say VERIFIED (ran it against the live admin and it passed, with the result line), and say what it can and cannot catch.

### Task 1: B2B pickup orders

Pages: Master directory is not involved; the module is "B2B pickups" (`/business-pickup-schedule/b2b-list-pickup-schedule/{Ongoing,Completed,Cancelled}`, details pages under `/business-pickup-schedule/`). Explore the live pages first (Playwright through `openSession`), then write 2 to 3 chains that check real behaviour, for example: the three status tabs show consistent counts and rows (a row on Ongoing is not also on Completed), a row's details page opens and shows the same customer, status and slot as the list row, search by mobile finds the row. Add the verbs in `src/admin/` (new file `b2b.mjs`) and register them in `src/chains/vocabulary.mjs`.
Done when: the chains run clean with `ecocrew-qa chains run --id <id>` as Super Admin, tests green, catalogue rows added.

### Task 2: Eco store orders and Cancel eco store

Pages: "Eco store orders" and Master directory > "Cancel eco store" / "Eco store". Same approach as Task 1 (explore, then 2 to 3 chains): tab/status consistency, list-to-details agreement, cancel-reason list is non-empty and has no duplicates. New file `src/admin/ecostore.mjs`.
Done when: as Task 1.

### Task 3: Customer issues (all five sub-lists)

Pages: Customer issues (users, business, pickups/delivery agents, warehouse manager, driver). Chains: each sub-list loads and its filters narrow it, a row opens its detail with the same ticket id and status, status filter values match the statuses present in rows. New file `src/admin/issues.mjs`. If a sub-list is empty on this environment the chain is `NotApplicable` for that sub-list with the reason, not a pass.
Done when: as Task 1.

### Task 4: Warehouse downstream: drivers, fleet, dismantle, outward

Pages under Warehouse (per warehouse) and Master directory entries for drivers/fleet. Explore which pages exist for the Kadapa warehouse ("QA Rayachoti Warehouse"), then add chains that check: stock rows add up to the total on each stock-bearing page (reuse `stock-summary-adds-up` logic), lists and filters work, a driver/fleet row opens its detail. Do not create drivers or vehicles. New file `src/admin/warehouse-ops.mjs`.
Done when: as Task 1.

### Task 5: Settlements

Pages: Settlements > Pickup expenses, Warehouse expenses, Admin expenses, NGO payments, Referrals. Chains: totals shown equal the sum of listed rows where the page shows a total; date filters narrow rows and keep totals consistent; a row's amount format is a valid number. New file `src/admin/settlements.mjs`.
Done when: as Task 1.

### Task 6: Role edits take effect, and CRUD paths

Complete `role-edit-takes-effect` (it exists as a chain; read it and its notes, make it run for real without breaking a real role: use a throwaway role created and deleted by the chain) and add one chain per module that has an Add/Edit/Delete UI and can be cleaned up completely (for example rate card category, NGO, FAQ, cancellation reason): create a QA-named record, find it in the list, edit it, delete it, confirm it is gone. Skip modules whose records cannot be deleted. Files: `src/admin/crud.mjs` plus verbs.
Done when: as Task 1, and every created record is gone after the chain (state how you checked).

### Task 7: Tester release readiness

(a) `README.md` quick-start for a tester with only a Web Admin URL and a Super Admin login: install, `init`, `doctor`, `chains run-all`, reading the report, where bug lists go. Keep it under 120 lines; no personal data. (b) Remove the hard-coded password prefix from `tests/skill.test.mjs` (a test must not contain any real password fragment) while keeping what the test checks. (c) Make sure `.gitignore` covers `.env`, `sessions/`, `runs/`, `ecocrew.qa.config.json`, `.superpowers/`. (d) Run `claude plugin validate .`. (e) Update `skills/ecocrew-qa/SKILL.md` for any new command or flag, and `docs/CHAINS.md` totals.
Done when: `npm test` green, `claude plugin validate .` passes, the README steps are accurate against the CLI help.
