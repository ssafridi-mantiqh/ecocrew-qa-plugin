# ecocrew-qa-plugin

A QA assistant for the Ecocrew **Web Admin** and the three apps around it (User, Pickup, Warehouse). It automates the repetitive checks a tester does by hand, for the **franchise model**: a super admin and a city sub-admin (for example Rayachoti-admin) side by side.

You need the finished product and test credentials. You do **not** need the source code.

## What it does

Two ways to test:

1. **Order flow** (`run b2c`): places a real B2C order on the sandbox and walks it through the User App, the admin, the Pickup App, the Warehouse App and back, checking both admin views at every step.
2. **Chains** (`chains ...`): small checks that follow one change across connected modules ("change a role, does the sub-admin's sidebar change?", "is every rate-card item offered in the Pickup App?", "can a franchise admin read another city's data?"). Pick a module and run every chain that touches it, or run everything.

Every run writes a report with: what passed, what failed, **known issues** (work in progress on the product side), differences between the two admin views, **backend and network findings** (5xx, slow calls, console errors), anything **Left behind** on the sandbox, and a last line saying whether a stronger model is needed (`Needs a stronger model: yes|no`).

Chain list: [docs/CHAINS.md](docs/CHAINS.md). Latest results and what is still not covered: [docs/acceptance-slice2-2026-12-01.md](docs/acceptance-slice2-2026-12-01.md). Bugs found so far: [docs/bugs-2026-12-02.csv](docs/bugs-2026-12-02.csv).

## What you need

- Node 24 or newer; run `npm install` once in this folder.
- Google Chrome (the admin checks drive your installed Chrome).
- Chains that need a phone, and the order flow: `adb` (Android platform-tools), an Android phone with USB debugging on, the **SIT** builds of the User, Pickup and Warehouse apps, **Maestro 2.13.0** (`MAESTRO_BIN` points at it). Turn on Do Not Disturb so banners do not cover taps. Read-only admin chains need **no phone**.
- Test accounts: a super admin, a city sub-admin, a customer, a pickup executive and a warehouse manager.

## Set up

1. Copy `.env.example` to `.env` and fill it in. Names only, here: `ECOCREW_SUPERADMIN_PASSWORD`, `ECOCREW_SUBADMIN_PASSWORD`, `ECOCREW_CUSTOMER_OTP`, `ECOCREW_EXECUTIVE_PASSWORD`, `ECOCREW_MANAGER_PASSWORD`, `MAESTRO_BIN`. The `.env` file is never committed. Passwords are never written into the config, the run state, the reports or the phone logs.
2. `ecocrew-qa init` asks a few questions (admin URL, API URL, city, customer, the sub-admin's email and role) and writes `ecocrew.qa.config.json` (no secrets).
3. `ecocrew-qa doctor` checks your machine and phone. Fix every `✗`.

(`ecocrew-qa` is `node bin/ecocrew-qa.mjs` if you have not linked the package.)

## Commands

| Command | What it does |
|---|---|
| `ecocrew-qa init [--yes]` | Set up or update your config. |
| `ecocrew-qa doctor` | Check Node, adb, the phone, the apps, Maestro, your variables, Do Not Disturb. |
| `ecocrew-qa preflight` | Read-only: wrong city, a still-open order, missing slot limit. Prints a network summary. |
| `ecocrew-qa run b2c [--yes] [--resume <runId>]` | The order flow. **Creates and changes sandbox data**; asks first unless `--yes`. `--resume` continues a stopped run. |
| `ecocrew-qa chains map` | Which chains touch each module. |
| `ecocrew-qa chains list [--module <m>]` | Describe the chains (needs the phone? changes data? which persona?). |
| `ecocrew-qa chains run --module <m>` | Run every chain that touches that module. `--id <chain>` runs one. |
| `ecocrew-qa chains run-all` | Run every **read-only** chain that needs **no phone**, in one run with one report and a per-chain summary. |
| `ecocrew-qa chains run-all --with-phone` | Also the read-only chains that use the phone (the customer must have no open order). |
| `ecocrew-qa chains run-all --with-changes` | Also the chains that **create or change data** (they clean up after themselves; see Safety). |
| `ecocrew-qa feedback <runId>` | Bundle a run (redacted, no raw device logs) with your `agent_feedback.json` to send back. |
| `ecocrew-qa scrub-runs` | Remove your passwords and codes from any older `runs/` folders. |

Add `--yes` to skip the one question asked before data is changed. Add `--url <adminUrl> --api <apiBase>` (both together) to point one run at another environment, for example a PR preview.

## Safety

- **Production guard.** A run that creates or changes data refuses any URL whose host does not contain a whole word like sandbox, staging, test, dev, qa, uat, preview or localhost. `--allow-production-writes` overrides it: do not use it unless the owner said so. Read-only chains run anywhere.
- **Test records are labelled** `QA-<run>-...`. Chains that change data delete or restore what they touched. Records the product cannot remove (executives can only be blocked) are listed under **Left behind** in the report.
- **A chain that creates an order** (`group-slot-limit-blocks-order`) tells you so: cancel that order in the User App (Track Pickup > Cancel Pickup) before the next run, because a customer cannot place a second order while one is open.
- The shared sandbox is used by other people. Roles, orders and executives can change under your run; chains read the current role instead of assuming it.

## Reading a report

`runs/<runId>/report.md`: the first line is PASSED, PASSED with N known issues, FAILED at a step, or NOT COMPLETED. A **known issue** is a real mismatch the owner has said is work in progress (the chain explains which); it does not fail the run. Under **What to do next** you get plain-language steps for the step that failed. `network.json` has the admin traffic summary. Phone screenshots are in `maestro/<flow>/`.

## If something goes wrong

- *Sign-in loops back to the sign-in page*: the sandbox deployment may be broken (the admin calling the API without `/sandbox`). Check in a normal browser first.
- *Slow or timing out*: the sandbox list APIs take 3 to 8 seconds; the tool waits and retries sign-in three times. Run again.
- *"Phone flow ... stopped at ..."*: look at the screen the report names. Usual causes: a tour or battery dialog, the customer has an open order, the phone is locked.
- *A chain says the result is inconclusive*: it stopped before the point it was testing (for example the app did not log in). Fix that and run it again; it never counts as a pass.

## Add a chain

Write one YAML file in `chains/` (see any existing one). Steps are `admin: <persona>` or `app: <name>` plus `do: <verb>`, and `expect:` steps compare saved values (`same-items`, `equals`, `subset-of`, `visible`, `not-visible`, `empty`, `differs`). The verbs are in `src/chains/vocabulary.mjs`; a missing verb is a small new function, not a hack in the file. A chain that changes data must declare `mutates: true`, a `cleanup` with a `how` text for a person, and optionally `leaves:`. `known: <reason>` turns a failing expectation into a known issue.

## Not covered yet

B2B order flow; UPI or Donation paid to the executive and the customer choosing UPI on a phone; payout visibility after the customer submits; an executive getting a new order before the warehouse unloads (needs a second customer); the Warehouse App beyond unloading; successful create or edit flows for most forms (only the executive and the slot override have one); filters on list pages; Eco store, Drives, Fleet and Driver (left out of the franchise model). See the acceptance doc for the full list.

## Portability (read before testing another city)

The city, the sub-admin role and the customer come from your config. A few chains still name Kadapa's setup directly in their YAML: the slot-limit chains use the group `Sanjeev Nagar`, and `dashboard-scoped-by-city` and `franchise-cannot-read-other-cities` compare Kadapa with `Tirupati`. For another city, edit those names in the chain files (the group is the one your customer's address belongs to; the comparison city is any city with a different number of orders). Parameterising them is on the to-do list.

## Agent skill

For Antigravity or any agent: `skills/ecocrew-qa/SKILL.md`. A cheap model can start the commands and relay the report; hand over to a stronger model only when the last line says so.

## Tests

`npm test` runs the unit tests (no phone or network needed).
