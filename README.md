# ecocrew-qa-plugin

A QA assistant for the Ecocrew **Web Admin** and the three apps around it (User, Pickup, Warehouse). It automates the repetitive checks a tester does by hand, on **any deployed Web Admin URL**. A **Super Admin login alone is enough**; add a city sub-admin (franchise model) or any other role and more checks switch on. Checks whose login you did not configure are **skipped**, never failed. You need the finished product and test credentials. You do **not** need the source code.

## What it does

Two ways to test:

1. **Order flows** (`ecocrew order b2c`, `ecocrew order b2b`; `ecocrew list` shows what you can test): `run b2b` registers a business in the User App, approves it in the admin, places a business pickup, assigns and collects it. `run b2c` places a real B2C order on the sandbox and walks it through the User App, the admin, the Pickup App, the Warehouse App and back, checking both admin views at every step.
2. **Chains** (`chains ...`): small checks that follow one change across connected modules ("change a role, does the sub-admin's sidebar change?", "is every rate-card item offered in the Pickup App?", "can a franchise admin read another city's data?"). Pick a module and run every chain that touches it, or run everything.

Every run writes a report with: what passed, what failed, **known issues** (work in progress on the product side), differences between the two admin views, **backend and network findings** (5xx, slow calls, console errors), anything **Left behind** on the sandbox, and a last line saying whether a stronger model is needed (`Needs a stronger model: yes|no`). Chain list: [docs/CHAINS.md](docs/CHAINS.md). What it is and why (for Ecocrew staff): [docs/OVERVIEW.md](docs/OVERVIEW.md). Earlier acceptance notes: [docs/archive/](docs/archive/).

## What you need

- Node 24 or newer; run `npm install` once in this folder.
- Google Chrome (the admin checks drive your installed Chrome).
- Chains that need a phone, and the order flow: `adb` (Android platform-tools), an Android phone with USB debugging on, the **SIT** builds of the User, Pickup and Warehouse apps, **Maestro 2.13.0** (`MAESTRO_BIN` points at it). Turn on Do Not Disturb so banners do not cover taps. Read-only admin chains need **no phone**.
- Test accounts: a super admin, a city sub-admin, a customer, a pickup executive and a warehouse manager.

## Where things are kept

Everything the tool writes (config, `.env`, `runs/`, browser `sessions/`, `feedback-bundles/`) lives in `~/.ecocrew-qa/`, so an installed copy stays read-only. `ECOCREW_QA_HOME` changes the folder. A config in the current folder is ignored; to work from a checkout, point `ECOCREW_QA_HOME` at it. Saved browser sessions are per admin URL and private to you (file mode 600).

## Quick start (Web Admin only, no phone)

You need a Web Admin URL and a Super Admin login. Use a sandbox or staging URL.

1. **Install.** In Claude Code: `/plugin marketplace add ssafridi-mantiqh/ecocrew-qa-plugin`, then `/plugin install ecocrew-qa@ecocrew-qa` (the repository is private: you need read access). Or clone it and run `npm install`; `ecocrew-qa` below is `node bin/ecocrew-qa.mjs` if the package is not linked.
2. **Set the password.** Create `~/.ecocrew-qa/.env` (make the folder if it is missing; use the names in `.env.example`) and put your Super Admin password in `ECOCREW_SUPERADMIN_PASSWORD` (or export it). The same file can hold the target and login ids (`ECOCREW_ADMIN_URL`, `ECOCREW_SUPERADMIN_EMAIL`, `ECOCREW_CITY`, `ECOCREW_SUBADMIN_EMAIL`, `ECOCREW_CUSTOMER_MOBILE`, ...); a value there wins over the config, and there is no default admin URL. Other names: `ECOCREW_SUBADMIN_PASSWORD`, `ECOCREW_CUSTOMER_OTP`, `ECOCREW_EXECUTIVE_PASSWORD`, `ECOCREW_MANAGER_PASSWORD`, `MAESTRO_BIN` (phone only). `.env` is never committed and passwords never reach the config, reports or logs.
3. **`ecocrew setup --profile web`** asks for the admin URL, an optional environment name, your Super Admin email, optionally one more login (`name=email`; password variable `ECOCREW_<NAME>_PASSWORD`) and a city. It writes `ecocrew.qa.config.json` (no secrets). Without a terminal (an agent's shell), or with flags, it asks nothing: `ecocrew setup --profile web --url <admin url> --env sandbox --email <super admin email> --login subAdmin=<email> --city <city>`. It warns when the URL looks like production, whatever `--env` calls it.
4. **`ecocrew check --profile web`** checks Node, that the admin URL answers and that your passwords are set. Fix every `✗`. Once a run has signed in, the tool keeps a saved login session for that URL; runs then go without the password until the session expires (then chains are skipped with a reason until you set the password again). Plain `doctor` also checks the phone, apps and Maestro.
5. **`ecocrew test all`** runs every module's read-only journeys that need no phone, in one run with one report. **`ecocrew audit`** then checks the whole admin (slower, many pages): page titles, refresh, forms, filters, search, access. A journey follows one change across screens, apps or modules; an audit crawls pages. They are separate so testing one module never turns into a site crawl. Add `--with-phone` or `--with-changes` only when you mean it (see Safety).
6. **Read the report** (below) and run **`ecocrew bug`** to turn the failures into `runs/<runId>/bugs.csv`.

## Commands

The command is `ecocrew`. The old `ecocrew-qa` name and the old verbs still work:

| Plain verb | Old name | What it does |
|---|---|---|
| `ecocrew setup` | `ecocrew-qa init` | Save your admin URL and logins |
| `ecocrew check` | `ecocrew-qa doctor` | Is this machine ready? |
| `ecocrew list` | `ecocrew-qa run` (menu) | What you can test |
| `ecocrew test <module>` / `test a,b,c` / `test all` | `ecocrew-qa run <flow>` | Run one module's journeys, several modules in one run (one sign-in), or every module's |
| `ecocrew audit` | (new) | Whole-site page checks, read-only |
| `ecocrew intake <module>` | (new) | Ask what to test with (city, group, order, ...) and save it for the run |
| `ecocrew order b2c` / `order b2b` | `ecocrew-qa run b2c` / `run b2b` | A real sandbox order, end to end |
| `ecocrew report` | (new) | Path and result of the latest report |

| Command | What it does |
|---|---|
| `ecocrew setup [--yes] [--profile web] [--url --env --email --login --city]` | Set up or update your config (`--profile web`: the short, no-phone questions; flags save in one shot without questions). |
| `ecocrew check [--profile web]` | Check Node, adb, the phone, the apps, Maestro, your variables, Do Not Disturb. With `--profile web`: Node, the admin URL and your admin passwords only. |
| `ecocrew diagnose --order <id>\|--phone <mobile> [--all-cities]` | Read-only triage: searches every order list (B2C and B2B; ongoing, completed, cancelled) for the id or mobile and says where it lives. Searches the configured city; `--all-cities` searches every city. |
| `ecocrew screen` | Prints what is on the connected phone's screen and where to tap, using `adb` only (the fallback when Artemis is not available). |
| `ecocrew discover` | Read-only: signs in as the Super Admin and prints the live city list, sidebar entries, sidebar group headings and the detected API base, so you can pick names instead of typing them. |
| `ecocrew intake <module>\|--module <m>\|--tag <t>\|--id <chain> [--set id=value] [--defaults] [--no-live] [--run]` | Asks the values the chosen checks need, one question at a time: a city, a group, an order, an executive, ... It offers what the admin lists now as numbered choices (read-only, as the Super Admin; `--no-live` to type them instead) and Enter keeps a default. The answers are saved as `runs/<runId>/inputs.json`; run with `ecocrew test <module> --inputs <runId>`, or add `--run`. Without a terminal (an agent) it prints the questions as JSON; answer with `--set id=value` (a value or its pick number) or `--defaults`. `test`, `chains run` and `needs` also take `--set id=value` and `--inputs <runId>`. |
| `ecocrew needs [--module <m>\|--tag <t>\|--id <chain>]` | The requirement gate: per chain, what is ready, skipped (login not configured), blocked (something missing) or needs a person's answer. Changes nothing. |
| `ecocrew preflight` | Read-only: wrong city, a still-open order, missing slot limit. Prints a network summary. |
| `ecocrew bootstrap [--only executive,manager,subadmin] [--warehouse <name>] [--admin-role <role>] [--no-admin] [--yes]` | Creates the QA logins a new environment lacks (executive, warehouse manager, franchise admin) from the Super Admin and adds them to `~/.ecocrew-qa/.env` (never overwriting a value already there) and your config. `--no-admin` skips the franchise admin. Executives and managers cannot be deleted, only blocked. The franchise admin gets an existing role (roles are not edited) and, as seen on 2026-12-03, no warehouse: the admin form has no way to assign one. |
| `ecocrew order b2b [--yes] [--resume <runId>] [--cancel-on-stop]` | The business flow: register a business (or reuse `business.name`), approve it, place a one-time pickup, assign, collect with the Pickup App's Business tab. Stops at the closed order (unloading is not part of it). **Creates sandbox data**; asks first unless `--yes`. Optional config: `business.{name,upiId,addressLine}`, `run.b2bMaterial`, `run.b2bWeightKg`, `run.b2bRatePerKg` (checks the amount against that rate). |
| `ecocrew order b2c [--yes] [--resume <runId>]` | The order flow. **Creates and changes sandbox data**; asks first unless `--yes`. `--resume` continues a stopped run. `--executive-payment Cash|UPI|Donation` and `--payout Donation|UPI` pick the payment variant for one run. A stopped run keeps its open order so `--resume` can carry on (a new run cannot start while it is open); `--cancel-on-stop` cancels it instead. |
| `ecocrew test [<module>]` | Natural names for the checks. `b2c` and `b2b` are the order flows above; `groups`, `pincodes`, `warehouses`, `settlements`, `roles`, `rate-card`, `ecostore`, `executives`, `orders` (B2C), `b2b-orders`, `dashboard`, `cities`, `managers`, `stock`, `ngos`, `configuration`, `cancel-reasons`, `customer-issues` run that module's journeys (web only, read-only); `all` is every module's journeys; `audit` is the whole-site page checks (`ecocrew audit`). `chains run-all` still runs both. `--with-phone` adds the phone chains (pincodes is web only without it), `--with-changes` the data-changing ones. No flow prints a numbered menu (without a terminal it prints the list and exits 2). `chains ...` keeps working. |
| `ecocrew edgecase add\|list\|suggest [--from <runId>] [--accept 1,3]` | Teach the plugin your own edge cases (next section). |
| `ecocrew chains map` | Which chains touch each module. |
| `ecocrew chains list [--module <m>]` | Describe the chains (needs the phone? changes data? which persona?). |
| `ecocrew chains run --module <m>` | Run every journey that touches that module (audits are excluded). `--id <chain>` runs one; `--tag <suite>` runs a suite (`generic`, `resilience`, `lists`, ...). |
| `ecocrew chains run-all` | Run every **read-only** chain that needs **no phone**, in one run with one report and a per-chain summary. |
| `ecocrew chains run-all --with-phone` / `--with-changes` | Also the read-only chains that use the phone (the customer must have no open order) / also the chains that **create or change data** (they clean up after themselves; see Safety). |
| `ecocrew bug add` | Asks about a bug you found by hand and appends a row to `runs/manual-bugs.csv` (same sheet columns). Nothing is sent anywhere. |
| `ecocrew bug [--from <runId>] [--existing <csv>] [--include-known]` | Write `runs/<runId>/bugs.csv` (the team bug-sheet columns) from a run's failures and backend errors. A run also does this itself at the end: on a terminal it asks first, without one (an agent) it saves without asking; `--save-bugs` / `--no-save-bugs` decide either way. Nothing is sent anywhere; an agent adds the rows to the spreadsheet after the tester approves. |
| `ecocrew feedback <runId>` | Bundle a run (redacted, no raw device logs) with your `agent_feedback.json` to send back. |
| `ecocrew scrub-runs` | Remove your passwords and codes from any older `runs/` folders. |

Add `--yes` to skip the one question asked before data is changed (it never approves a human gate, below). Add `--url <adminUrl>` to point one run at another environment, for example a PR preview: the API base is detected from the admin's traffic and shown in the report (`--api <apiBase>` sets it yourself). `--city <name>` picks the header city for that run (a new environment may not have the city in your config). `--env <name>` uses an environment saved in your config (`environments: { uat: { adminUrl } }`).

## Edge cases you know

`ecocrew.edgecases.yaml` (git-ignored; path in config `edgeCases.file`) lists cases `run b2c` and `run b2b` check after a step you name. Each has `id, flow, after, title, expect` (your words) and one `check`: `admin-stage-is` (`stage`), `admin-amount-equals` (`value`), `admin-payment-mode-is` (`mode`), `ui-text-visible` (`app`, `text`; needs the phone) or `note-only` (reported as NOT TESTED). They only read. A case that is not met fails its step with its id and your wording, and `ecocrew bug` turns it into a bug row. `edgecase add` asks the questions, `edgecase suggest` lists candidates from your last run (steps that were only OBSERVED, failed or not run; `--accept 1,3` adds them as notes). Example: [examples/ecocrew.edgecases.example.yaml](examples/ecocrew.edgecases.example.yaml).

## Human gates

Some things are for a person to decide. The run then stops as **NEEDS HUMAN** (exit code 3) and the report says what is wanted and the exact command to continue: **file uploads** (for example the executive form's ID proof: `--approve <gateId>` uses the tool's tiny placeholder image, `--file <gateId>=<path>` uses your own file), **values only you know** (`customer.group`, `city.comparisonName` in your config), and, for later features, destructive actions, credentials and writes outside this machine. `--yes` never approves these. A check whose starting data is missing on that environment (no order for the configured customer, a warehouse with no stock) ends as **NOT APPLICABLE** (exit code 0): the report names what is missing, and nothing is counted as a failure.

## Safety

- **Production guard.** A run that creates or changes data refuses any URL whose host does not contain a whole word like sandbox, staging, test, dev, qa, uat, preview or localhost. `--allow-production-writes` overrides it: do not use it unless the owner said so. The check runs again on the API base the admin actually calls (a sandbox-looking admin on a production API is refused), and if the base cannot be found a data-changing run refuses. Read-only chains run anywhere.
- **Test records are labelled** `QA-<run>-...`. Chains that change data delete or restore what they touched. Records the product cannot remove (executives can only be blocked) are listed under **Left behind** in the report.
- **A chain that creates an order** (`group-slot-limit-blocks-order`) tells you so: cancel that order in the User App (Track Pickup > Cancel Pickup) before the next run, because a customer cannot place a second order while one is open.
- The shared sandbox is used by other people. Roles, orders and executives can change under your run; chains read the current role instead of assuming it.

## Reading a report

`runs/<runId>/report.md`: the first line is PASSED, PASSED with N known issues, FAILED at a step, or NOT COMPLETED. A **known issue** is a real mismatch the owner has said is work in progress (the chain explains which); it does not fail the run. Under **What to do next** you get plain-language steps for the step that failed. `network.json` has the admin traffic summary. Bug lists are written by `ecocrew bug` to `runs/<runId>/bugs.csv` (nothing is sent anywhere; you decide what goes to the team's sheet). Phone screenshots are in `maestro/<flow>/`.

## If something goes wrong

- *Sign-in loops back to the sign-in page*: the sandbox deployment may be broken (the admin calling the API without `/sandbox`). Check in a normal browser first.
- *Slow or timing out*: the sandbox list APIs take 3 to 8 seconds; the tool waits and retries sign-in three times. Run again.
- *"Phone flow ... stopped at ..."*: look at the screen the report names. Usual causes: a tour or battery dialog, the customer has an open order, the phone is locked.
- *A chain says the result is inconclusive*: it stopped before the point it was testing (for example the app did not log in). Fix that and run it again; it never counts as a pass.

## Add a chain

Write one YAML file in `chains/` (see any existing one). A value the tester should choose goes under `inputs:` and is named `{{input.<id>}}` (see `docs/CHAINS.md`). Steps are `admin: <persona>` or `app: <name>` plus `do: <verb>`, and `expect:` steps compare saved values (`same-items`, `equals`, `subset-of`, `visible`, `not-visible`, `empty`, `differs`). The verbs are in `src/chains/vocabulary.mjs`; a missing verb is a small new function, not a hack in the file. A chain that changes data must declare `mutates: true`, a `cleanup` with a `how` text for a person, and optionally `leaves:`. `known: <reason>` turns a failing expectation into a known issue.

## Not covered yet

UPI or Donation paid to the executive and the customer choosing UPI on a phone; payout visibility after the customer submits; an executive getting a new order before the warehouse unloads (needs a second customer); the Warehouse App beyond unloading; the five Customer Support sub-lists (they need a Customer Support login); add, edit and delete for NGOs, the rate card and Feeds (their forms need an image upload, a human gate). Drivers and B2B rate card are hidden from every admin by the Web Admin, so they have nothing to test. `ecocrew chains map` shows what each module has.

## Portability

No chain names a sandbox city or group any more. `{{city}}` is your configured city (blank = the Super Admin works across all cities), `{{comparisonCity}}` is `city.comparisonName` or the first other city in the header selector (the report says when it was picked automatically), and `{{group}}` is `customer.group`, or else the group on the customer's most recent order in the admin panel (searched by `customer.mobile`; the report says when it was found that way). A customer with no order yet has no group to find, so the run stops and asks you. Chains that need a login you did not configure are skipped with the reason.

These names are now declared chain inputs, and `ecocrew intake` asks for them before a run (or pass `--set city=<name>`, `--set group=<name>`): a value given for the run wins over the config, and the report's **Inputs** section says which value each check used and where it came from. `docs/CHAINS.md` describes `inputs:`.

Role permissions and sidebars are edited by hand while testing, so the tool reads them live and never compares with an earlier run. The report's "What this admin shows (live)" section lists sidebar items that are not in `data/routes.json` ("not tested yet") and `coverage.md` shows which modules have no chain at all.

## Agents and developers

The agent skill (Antigravity or any agent) is `skills/ecocrew-qa/SKILL.md`: a cheap model can start the commands and relay the report, and hands over to a stronger model only when the last line says so. `npm test` runs the unit tests (no phone or network needed). Coding agents working on this repo should read `AGENTS.md` first.
