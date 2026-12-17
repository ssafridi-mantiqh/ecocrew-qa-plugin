---
name: ecocrew-qa
description: Use when a tester wants to test the Ecocrew Web Admin on any deployed URL (smoke, roles, lists, forms, resilience, connected-module chains), run the B2C order flow end to end with the phone apps, list bugs from a run, or check why a run failed.
---

# Ecocrew QA: Web Admin testing and the order flow

You drive a small command-line tool. The tool does the repeatable work; you ask the questions, confirm before anything changes, hand every human decision to the human, and recover from surprises.

## Start here: ask, then choose
Resolving the command: use `ecocrew` (the old name `ecocrew-qa` also works) if it is on the PATH; otherwise run `node <plugin-dir>/bin/ecocrew-qa.mjs` (everything below says `ecocrew`), and run `npm install` in `<plugin-dir>` first if `node_modules` is missing.
1. **Target.** Ask for the Web Admin URL (or a saved environment name) and which logins the tester has. **A Super Admin login alone is enough**; a city sub-admin or any other role is optional and enables more chains. There is **no default URL**: the target comes from `--url <adminUrl>` (the API base is detected; add `--api <apiBase>` only if asked), `--env <name>`, the saved config, or `ECOCREW_ADMIN_URL` in `~/.ecocrew-qa/.env`. Pass the same `--url` / `--env` to **every** command of the session (`check`, `needs`, `test`, ...) so each one looks at the same admin.
2. **Profile.** Web Admin only is the default (`--profile web`: no phone, no Maestro). The phone apps need `--profile full` (chosen automatically for `run b2c`, `run b2b` and `--with-phone`).
3. Run `ecocrew check --profile web --url <adminUrl>` (or `--env <name>`; plain `check` for the phone setup). Fix every line marked `✗`; `target` fails until both an admin URL and the Super Admin email are set. A Do Not Disturb warning is only a warning.
4. If there is no config, run `ecocrew setup --profile web` (URL, optional environment name, Super Admin email, optional other login, optional city) and ask the questions **one at a time**; do not guess answers. From an agent shell with no terminal, collect the answers from the tester first, then save in one shot: `ecocrew setup --profile web --url <url> --env <name> --email <super admin email> [--login name=email] [--city <city>]`. If it prints `Warning: ... looks like production`, tell the tester before any run.
5. Passwords and the customer login code come from environment variables in `~/.ecocrew-qa/.env` (names in `.env.example`; the same file may hold the URL, city, emails and mobiles). **Never ask for them in chat, never type them into a file, never echo them.** If one is missing, tell the tester which variable to set.
6. **Pick what to test.** Run `ecocrew list`, show the modules and suites, and ask **which module (its journeys), the whole-site audit (`ecocrew audit`), or everything** (`ecocrew test all`). A module run never includes the page-crawl audits. Do not default to the biggest run. When the tester picks several modules, run them in **one** command with commas (`ecocrew test dashboard,orders,users`): one browser, one sign-in per login, instead of one command (and one sign-in) per module.
   **Then ask what to test with.** Ask "What do you want to verify?", match it to a module or chain, then run `ecocrew intake <module> --url <adminUrl>` (or `--id <chain>`). Without a terminal it prints the questions as JSON: ask the tester **each question as written, one at a time**, show its `choices` (by `label`; a mobile only by its last 4 digits), say what Enter keeps (`default`), and never pick for them. Then save in one shot: `ecocrew intake <module> --url <adminUrl> --set <id>=<value or pick number> ...` (add `--defaults` to keep the rest). It prints the run command with `--inputs <runId>`: run the checks with that command. A question it could not list (`choicesError`) is still asked; the tester types the value. The order is: what to verify → match → intake → requirement gate (step 7, with the same `--inputs <runId>`) → run.
7. **Requirement gate.** Run `ecocrew needs --module <m> --url <adminUrl>` (or `--tag`, `--id`; same `--url`/`--env` as step 3, and the intake's `--inputs <runId>`) first. It lists, per chain, what is missing: the admin URL or Super Admin email, a login that is not configured (the chain is skipped, not failed), a password, a mobile number, the service group. Ask the tester for what only they know; never invent it.
   - **Logins the module needs** (sub-admin, executive, manager, User App customer): when `needs` names one, ask the tester which way they want:
     - **(a) Their own logins.** They put them in `~/.ecocrew-qa/.env` themselves: sub-admin `ECOCREW_SUBADMIN_EMAIL`, `ECOCREW_SUBADMIN_ROLE`, `ECOCREW_SUBADMIN_PASSWORD`; executive `ECOCREW_EXECUTIVE_MOBILE`, `ECOCREW_EXECUTIVE_PASSWORD`; manager `ECOCREW_MANAGER_MOBILE`, `ECOCREW_MANAGER_PASSWORD`; customer `ECOCREW_CUSTOMER_MOBILE`, `ECOCREW_CUSTOMER_OTP`. Name only the variables this module needs. `ecocrew discover` lists the live cities and sidebar to help them pick existing records.
     - **(b) Let the plugin create the Web Admin ones** (non-production URLs only): `ecocrew bootstrap --url <adminUrl> --city <city> --only subadmin,executive,manager` (only the missing ones; add `--warehouse <name>` for a manager, `--admin-role <role>` for a sub-admin). It signs in as the Super Admin, creates `QA-` accounts, and adds them to `~/.ecocrew-qa/.env` and the config, never overwriting a value already there. Executives and managers cannot be deleted, only blocked: **ask the tester before running it** and add `--yes` only after their yes. The User App customer cannot be created: ask for `ECOCREW_CUSTOMER_MOBILE` and `ECOCREW_CUSTOMER_OTP`.
8. **Confirm writes once.** Anything that changes data (`changes data` in `chains list`, `run b2c`, `run b2b`, `--with-changes`) needs the tester's yes first, naming the target.

## Human gates: stop and ask
When a report says **NEEDS HUMAN** (exit code 3) or prints "A person has to decide", do **not** continue by yourself and never add `--yes` to get past it. Tell the tester what it wants, then continue only with their answer:
- **upload**: the form needs a file (for example an ID proof). Show what the tool would upload; if the tester agrees add `--approve <gateId>`, or if they give their own file add `--file <gateId>=<path>`, and run the same command again.
- **input**: a value only they know (for example the customer's service group): they set it in the config (`customer.group`, `city.comparisonName`) and you run again.
- Other gates (destructive, credential, external write, production) work the same way: explain, wait for the human, resume with the command the report prints.

## Running
- `ecocrew preflight` is read-only: it reports a wrong city, an open order, a missing slot limit, or a User App that still needs its earlier order closed out. Report its output as it is.
- `ecocrew order b2c` places an order, assigns the executive, drives the Pickup and Warehouse apps, and has the customer rate it. **It changes sandbox data. Ask the tester to confirm first**, saying which customer, city and slot. Use `--yes` only when the tester has told you to.
- `ecocrew order b2b` registers a business in the User App (reuses `business.name` if configured), approves it under Businesses > Pending, places a one-time pickup from the business profile, assigns the executive on the B2B details page and has the Pickup App collect it. It stops at the closed order. **It changes sandbox data: confirm first**, naming the customer, city and business. The B2B rate card page is not open to Super Admin, so set `run.b2bRatePerKg` to have the amount checked.
- `ecocrew test <module>` is the natural way to pick a check: `b2c`, `b2b` (above) or the web-only flows `groups`, `pincodes`, `warehouses`, `settlements`, `roles`, `rate-card`, `ecostore`, `executives`, `orders` (B2C), `b2b-orders`, `dashboard`, `cities`, `managers`, `stock`, `ngos`, `configuration`, `cancel-reasons`, `customer-issues`, `all` (every module's journeys), and `audit` (the whole-site page checks: titles, refresh, forms, filters, search, access; run `ecocrew audit`). `chains run-all` still runs journeys and audits together. `run` alone prints a numbered menu: ask the tester which one (without a terminal it prints the list and exits 2). Web flows are read-only and need no phone; `--with-phone` adds the phone chains (pincodes stays web only without it) and `--with-changes` the data-changing ones (ask first). The `chains ...` commands still work. `ecocrew chains map` ends with how many Web Admin modules have a journey and which do not yet; each run's `coverage.md` says the same for that run.
- **Edge cases the tester knows.** When the tester says "you do not check X", offer `ecocrew edgecase add` (asks flow, the step it follows, title, what should be true in their words, and one check: `admin-stage-is`, `admin-amount-equals`, `admin-payment-mode-is`, `ui-text-visible`, or `note-only`). It writes `ecocrew.edgecases.yaml` (git-ignored; config `edgeCases.file`); see `examples/ecocrew.edgecases.example.yaml`. `edgecase list` shows them; after a run, `edgecase suggest` prints candidates (failed, only-OBSERVED or not-run steps) and `--accept 1,3` adds the chosen ones as notes. `run b2c|b2b` then runs the cases right after their step, read-only; an unmet case fails the step with its id and the tester's wording (`bug` turns it into a row), a `note-only` case is reported NOT TESTED. Never invent a case or an expectation for the tester.
- If a run stops, `ecocrew order b2c --resume <runId>` continues from the first unfinished step. Do not start a new run while an order is still open: preflight will refuse.

## Reading the result
- Everything is kept under `~/.ecocrew-qa/` (`ECOCREW_QA_HOME` changes it; inside the repo a local `ecocrew.qa.config.json` keeps the old folder layout). `runs/<runId>/report.md` is the report; `coverage.md` shows which modules were checked, skipped (and why) or have no chain. Quote the first line (PASSED or FAILED at <step>), the failed step's detail, and the "Differences between admin views" section.
- `runs/<runId>/run_state.json` holds the values read (order id, pickup code, unload OTP, stock before and after).
- `runs/<runId>/maestro/<flow>/` holds the phone screenshots and logs of each flow.
- Label what you say: **VERIFIED** (the report shows it), **OBSERVED** (seen but not proven), **HYPOTHESIS** (your explanation). Do not call a bug fixed or a flow working without the report.

## When a phone flow stops on an unexpected screen
The tool reports the failed Maestro step and its folder. To look at the phone yourself, use Artemis `mobile_get_device_state` with `view_type: "hierarchy"`.
- **Bounds are on a 0–1000 grid, not pixels.** Pixel x = value × screen width ÷ 1000; pixel y = value × screen height ÷ 1000.
- The Pickup App asks "Let app always run in background?" on every launch: tap **Deny**.
- Success pop-ups ("Pickup completed", "Reached at warehouse") stay until you tap their **X** (about the middle of the screen, a third of the way down).
- Hide the keyboard with the keyboard's own chevron. **Never press Back to close it**: Back leaves the app or closes the whole sheet and loses what was typed.
- Option labels contain hidden characters (a trailing tab, a leading emoji). Match them with a wildcard such as `Normal order.*` or `.*No tip`.
- A login screen mid-run means the session ended; the flows log in again by themselves when they relaunch.
- After a manual fix, resume with `--resume`; do not redo steps the report shows as passed.

## Bugs from a run, and the spreadsheet
- A run ends by listing the possible bugs. On a terminal it asks "Save them to a bugs file?"; without one (your shell) it writes `runs/<runId>/bugs.csv` without asking, so the run never waits. `--save-bugs` / `--no-save-bugs` decide it either way. If the tester found a bug by hand, run `ecocrew bug add` (it asks, then appends to `runs/manual-bugs.csv`). Both stay on the tester's machine.
- To rebuild the file later, run `ecocrew bug [--from <runId>] [--existing <csv of the team sheet>]`. It writes `runs/<runId>/bugs.csv` with the team's columns (`ID, Priority, Title, Module / App, Status, Steps to reproduce, Expected, Actual, Evidence (chain / where), Notes`). Priorities are suggestions; say so.
- **The tool never sends anything to Google.** You do that part: show the rows to the tester, ask which spreadsheet and tab (the team sheet has one tab per tester), get their approval for the external write, then append with your own Sheets plugin. If you have no Sheets access, hand over the CSV for manual import.

## What this does not cover yet
Web Admin now has chains for B2B pickups, Eco store, serviceability, role editing (CRUD and role-edit effects), settlements and warehouse operations. Not covered: the Customer Support portal's five sub-lists (an external app), polygon edge and hole cases for serviceability (the admin exposes no geometry), the Warehouse App beyond its stock summary (outward, dismantle, fleet, expenses, finance and recyclable shifting are planned), numeric validation on the rate card and Eco store product forms, and a customer payout by UPI (it errors on the QA environment: "The id provided does not exist"). Executive payment by Donation has been run on a phone; UPI got as far as the payout. Say so rather than claiming coverage.


## Chains: test connected modules (`ecocrew chains`)

- `ecocrew chains map` shows which chains touch each module; `chains list [--module <m>]` describes them.
- `ecocrew chains run --module <m>` runs every chain that touches that module (add `--yes` to skip the one data-change question); `--id <chain>` runs one.
- Every run writes `report.md` (steps, differences, backend and network findings) and `network.json` in `runs/<id>/`. The run prints `Live report (updated after every step): <path>` as soon as it starts: give the tester that path at once, and while the run is going its headline says IN PROGRESS. If the run cannot start (sign-in or network), the same file says `FAILED at setup: <reason>`. Never say "I'll update you when it finishes" without either waiting or giving that path.
- To show the choices use `ecocrew list` (prints and exits; the old `ecocrew-qa run --list` also works). Never run a bare `ecocrew-qa run` in a shell you cannot type into, and never pipe answers into a prompt: ask the tester one clear question, then run the command with its flags. `--help` after any command prints what it does and exits.
- The first line of a run, `State: <folder>`, says where config, `.env` and `runs/` live: `~/.ecocrew-qa` unless `ECOCREW_QA_HOME` says otherwise.
- If a step fails, read "What to do next" in the report; do not browse or take screenshots unless it says so.

## Handing over to a stronger model, and sending feedback

- The last line of every report says `Needs a stronger model: yes|no, because ...`. A cheap model should run commands and relay the
  report; when the line says yes, hand the run folder to a stronger model for diagnosis instead of guessing.
- After a run, write `runs/<runId>/agent_feedback.json` (shape in `schemas/agent_feedback.schema.json`: stuckPoints,
  unclearInstructions, retries, missingChecks, stepTimings) and run `ecocrew feedback <runId>`. The bundle in
  `feedback-bundles/<runId>/` has the redacted report, state and network summary and no raw device logs. Send it to the maintainers.

## Pointing the tool at another environment, and the production guard

- `--url <adminUrl>` points one run at another deployment; the API base is detected from the admin's own traffic and shown in the report (add `--api <apiBase>` to set it yourself). `--env <name>` uses a saved environment. If the configured and detected API bases differ, the report says so: do not guess which is right.
- A run or chain that creates or changes data is refused on any url whose host lacks a whole word such as sandbox, staging, test, dev, qa, uat,
  preview or localhost. `--allow-production-writes` overrides it; do not use it unless the owner said so. Read-only chains run anywhere.

## Run everything

- `ecocrew order b2c --executive-payment Cash|UPI|Donation --payout Donation|UPI` picks the payment variant for one order run (a resume needs the same flags again). A UPI payout currently errors on the QA environment ("The id provided does not exist"); an order stuck there can be released by changing its payment mode on the admin order page.
- `ecocrew chains run-all` runs every read-only chain that needs no phone (one report, one summary table). Add `--with-phone` for the read-only phone chains and `--with-changes` for the chains that create or change sandbox data (ask the person first). 66 chains today: 52 read-only no phone, 4 read-only phone, 10 change data (see `docs/CHAINS.md`).
- A saved login session (kept per admin URL after a sign-in) lets runs go without the password until it expires; `doctor` and `chains run-all` then do not demand `ECOCREW_*_PASSWORD` for that login. When it expires and no password is set, the affected chains are skipped with that reason (never failed); set the password and rerun.
- `ecocrew bootstrap [--only executive,manager,subadmin] [--warehouse <name>] [--admin-role <role>] [--no-admin] [--yes]` creates missing QA logins; `--no-admin` skips the franchise admin (the admin form cannot give it a warehouse). A login with only half its variables set (say a password but no mobile) is skipped with a note, never replaced.
- `ecocrew bug add` records a bug found by hand; `ecocrew bug [--from <runId>]` writes `runs/<runId>/bugs.csv`; nothing is sent until the tester approves.
- Read the report's first line and its "Chain summary" table. `known` rows are work in progress on the product side: report them, do not try to fix them.
- If a chain says the result is inconclusive, fix what it names (login, open order, phone state) and run only that chain again with `chains run --id <chain>`.
