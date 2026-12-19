# Ecocrew QA plugin: guide for coding agents

A Node 24 (ESM, no build step) command-line tool plus a skill that tests the Ecocrew Web Admin with Playwright and drives the phone apps (User, Pickup, Warehouse SIT) with Maestro. Testers use it on any deployed Web Admin URL; the B2C order flow runs end to end across admin and phones.

## Commands

- `npm test` runs the whole suite (`node --test`, about 1 s, no network, no phone). Run it before every commit; it must be green.
- `node bin/ecocrew.mjs check [<module>|--id <chain>|--tag <suite>|b2c|b2b] [--profile web|full] [--no-live] [--json]` is the one readiness command (`src/check.mjs`): setup (`src/doctor.mjs`), the `.env` variable names (never values), the per-chain requirement gate (`src/needs.mjs`) and, for `b2c`, the read-only preflight (`src/preflight.mjs`). It ends with "Ready. Next: <command>" or what to fix; exit 0/1. It changes nothing.
- `node bin/ecocrew.mjs list [<module>|--map]`: the orders and modules, a module's chains, or which chains touch each module.
- `node bin/ecocrew.mjs test <module>[,<module>...] | all | --id <chain> | --tag <suite> [--with-phone] [--with-changes]`: a module is a web flow (`groups`, `pincodes`, `warehouses`, `settlements`, `roles`, `rate-card`, `ecostore`, `executives`, `orders` (B2C), `b2b-orders`, `dashboard`, `cities`, `managers`, `stock`, `ngos`, `configuration`, `cancel-reasons`, `customer-issues`, `all`) that selects chains by module or tag (`selectForTest` in `src/chains/flows.mjs`); several run together with commas (one browser, one sign-in per login). Module flows and `all` pick `kind: journey` chains only; `ecocrew audit` picks `kind: audit`. `--id` runs one chain even when it needs the phone or changes data (it was named). No command prints a numbered menu (`test` alone prints the list and exits 2).
- The old names (`ecocrew-qa`, `init`, `doctor`, `needs`, `preflight`, `run`, `chains`) are removed: typing one prints its replacement and exits 2 (`REMOVED_COMMANDS` in `src/check.mjs`). Do not bring them back as aliases.
- `node bin/ecocrew.mjs edgecase add | list | suggest [--from <runId>] [--accept 1,3]` manages the tester's `ecocrew.edgecases.yaml` (git-ignored, `src/edgecases.mjs`): read-only extra steps that `order b2c|b2b` merge in after the step each names (`withEdgeCases`); an unmet case fails as `edgecase:<flow>:<id>` and `bug` reports it. Example: `examples/ecocrew.edgecases.example.yaml`.
- `node bin/ecocrew.mjs order b2c [--resume <runId>] [--cancel-on-stop]` places and completes a real order. It changes data.
- `node bin/ecocrew.mjs order b2b [--resume <runId>] [--cancel-on-stop]` registers and approves a business, places, assigns and collects a business pickup. It changes data.
- `bootstrap --city <c> [--only executive,manager,subadmin] [--warehouse <w>] [--admin-role <r>] [--no-admin]` creates the missing QA logins from the Super Admin and adds `ECOCREW_*_MOBILE` / `_EMAIL` / `_ROLE` / `_PASSWORD` to `~/.ecocrew-qa/.env` without overwriting set values (`src/admin/bootstrap.mjs`). A login with only half its variables set is skipped.

## Where things live

- `docs/SYSTEM.md` explains how the four surfaces, roles and modules connect (read it first). `data/flows.json` maps each flow step to its chains; `docs/FLOWS.md` is generated from it with `node src/flowsdoc.mjs`. Add a new chain to a flow step, or the test fails.
- `docs/GOAL.md` is the target: every Web Admin sidebar module covered by a journey, and the steps for adding a check.

- `chains/*.yaml`: one check per file (id, title, `connects` modules, `tags`, `needs`, `steps`, optional `cleanup`). Steps call verbs: `admin: <persona> do: <verb>` or `app: user|pickup do: <verb>`, then `expect: empty|equals|differs|same-items|subset-of|visible|not-visible`. The usual shape is a verb that returns a `problems` list and `expect: empty left: problems`.
- `src/chains/vocabulary.mjs`: the verbs. `src/chains/load.mjs` validates a chain file against them. A new verb needs a row in `docs/CHAINS.md` (a test enforces it).
- `src/admin/*.mjs`: Playwright readers and actors for admin pages (`checks`, `groups`, `ordercancel`, `slotlimits`, `serviceability`, ...). `src/steps/b2c.mjs`: the b2c steps. `src/orchestrator.mjs`: runs steps, resumes, runs `always` cleanup steps.
- `flows/maestro/*.yaml`: phone flows. Parameters must be listed in `PARAMS` in `tests/maestro.test.mjs`. Every flow that launches an app clears its state.
- `skills/ecocrew-qa/SKILL.md`: how an agent talks a tester through a run. `.claude-plugin/` is the Claude Code manifest and marketplace; `plugin.json` at the root is the Antigravity one.
- `tests/`: unit tests next to the module they cover (`tests/<module>.test.mjs`). Pure parsers get tests; live checks are verified by running them.

## Principles (do not break)

1. **Live state over recorded state.** Read what the admin and apps show now; never hardcode a city, group, warehouse or name. Config values come from `ecocrew.qa.config.json`; chain arguments may use `{{input.<id>}}` for a value declared under the chain's `inputs:` (`src/inputs/`, documented in `docs/CHAINS.md`); `{{city}}`, `{{comparisonCity}}`, `{{group}}`, `{{visiblePaths}}` are short for the same and must be declared too. `ecocrew intake` asks them and saves `runs/<runId>/inputs.json`.
2. **Admin settings drive app behaviour.** Payout mode follows the customer's last mode or profile default; the pickup charges sheet appears only when "B2C pickup charge" is Active in Configuration (per city); `app_version` drives the forced update gate; Slots and group service days decide which slots the app offers; an order's group and city come from its address pincode. Before calling an app difference a failure, look at the matching admin page and say which setting drives it.
3. **Skip is not fail.** A check that does not apply (no stock yet, no sub-admin configured, no config for a probe) is skipped or `NotApplicable` with the reason, never a failure.
4. **Humans decide outward-facing and irreversible actions.** Uploads, destructive actions, credentials, external writes and production changes go through a human gate (`src/human-gate.mjs`); never add `--yes` or `--approve` to get past one on your own.
5. **Evidence for every verdict.** Label results VERIFIED (a test, run or screenshot proves it), OBSERVED (seen, not proven), HYPOTHESIS, or NOT TESTED. Do not call something fixed or working without the output.
6. **Never leave test data behind.** Mutating chains clean up after themselves (`cleanup:`), and the b2c run cancels its leftover order only with `--cancel-on-stop`, otherwise leaves it so the run can be resumed. Do not place orders in a loop: one open order blocks the next run on purpose.

## Safety and secrets

- There is no default admin URL: `--url`, the config or `ECOCREW_ADMIN_URL` must name one, or target commands exit 2 (`missingTarget` in `src/config.mjs`). Non-secret identifiers (`ECOCREW_ADMIN_URL`, `_API_BASE`, `_CITY`, `_SUPERADMIN_EMAIL`, `_SUBADMIN_EMAIL`, `_SUBADMIN_ROLE`, `_CUSTOMER_MOBILE`, `_EXECUTIVE_MOBILE`, `_MANAGER_MOBILE`) are read from env over the config file (`ENV_FIELDS`).
- Passwords and the customer OTP come from environment variables (`ECOCREW_<PERSONA>_PASSWORD`, `ECOCREW_CUSTOMER_OTP`) or the git-ignored `.env`. Never write one into a file, a test, a commit, a log or a chat message, and never echo it. Run output is scrubbed (`src/redact-files.mjs`); keep it that way when you add logging.
- `report.md`, `report.html` and `bugs.csv` also mask personal details (`maskPersonal` in `src/mask.mjs`, called from `scrubText` and the bug writer): mobiles to their last 4 digits, emails to first letter and domain, and quoted names next to a person word (user, customer, executive, manager, driver, or "name" in a finding about one) to initials. When a check reports a person, quote the name after such a word (`executive "${name}"`), or it is not masked. `run_state.json` stays unmasked so a run can resume.
- `.env`, `ecocrew.qa.config.json`, `sessions/` and `runs/` are git-ignored and personal. Do not commit them or paste their contents into issues or PRs.
- A host whose name has no sandbox/staging/test word is treated as production: data changes need `--allow-production-writes` and the person's say-so for that host.
- Executives and managers cannot be deleted from the UI, only blocked: create them sparingly (`bootstrap`), reuse the ones in config.

## Phone gotchas (learned the hard way)

- Maestro cannot see bottom sheets or system dialogs: press them by position, or read them with `adb` (`src/adb_ui.mjs`). Bounds from Artemis are on a 0-1000 grid.
- Turn Do Not Disturb on before a phone run (banners cover taps). If the phone was used by hand, run `adb shell am force-stop com.android.settings` first: a stale Settings screen makes the Pickup App's battery dialog reveal that screen instead of the app.
- The Pickup App geofence needs the phone near the pickup address; the Warehouse/Pickup/User apps are separate SIT packages (`com.ecocrew.app.sit`, `com.ecocrew.pickup.sit`, warehouse).
- The User App address search is a plain places search; "area not serviceable" appears only after Continue.

## Conventions

- Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`, `docs:`, `style:`). Work on a branch, open a PR to `main`; merge only when the owner says so.
- Keep comments that explain why (admin behaviour, device quirks); do not delete unrelated comments. Match the existing style: small named functions, pure parsers separated from Playwright code so they can be unit tested.
- Every chain has a `kind:`. `journey` follows one change across screens, apps or modules (list, detail and the dependent surface must agree) and runs under `ecocrew test <module>`. `audit` crawls pages and runs under `ecocrew audit`. The loader refuses a journey that uses a page-crawl verb (`CRAWL_VERBS` in `src/chains/load.mjs`).
- When you add a chain: write the YAML (with its `kind:`), add or reuse a verb, add a catalogue row in `docs/CHAINS.md`, add a parser test, run `npm test`, then run the chain once against a real admin and say what it showed.
