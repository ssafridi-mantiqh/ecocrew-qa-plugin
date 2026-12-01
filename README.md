# ecocrew-qa-plugin

Runs the Ecocrew **B2C order flow** end to end on the sandbox and checks it in the Web Admin as the super admin and as a city sub-admin, at every step. You need the finished apps and test credentials; you do not need the source code.

Status: first slice. It covers the B2C flow only (see "Not covered yet").

## What you need
- Node 24 or newer, and `npm install` run once in this folder.
- Google Chrome (the admin checks drive your installed Chrome).
- `adb` (Android platform-tools) and an Android phone with USB debugging on, with the **SIT** builds of the User, Pickup and Warehouse apps installed. Turn on Do Not Disturb so banners do not cover taps.
- **Maestro 2.13.0** (the phone driver). Set `MAESTRO_BIN` to its `maestro` file.
- Test accounts: a super admin, optionally a city sub-admin, a customer, a pickup executive and a warehouse manager.

## Set up
1. Copy `.env.example` to `.env` and fill in the values. Names only, here:
   `ECOCREW_SUPERADMIN_PASSWORD`, `ECOCREW_SUBADMIN_PASSWORD` (only if you test as a sub-admin), `ECOCREW_CUSTOMER_OTP`, `ECOCREW_EXECUTIVE_PASSWORD`, `ECOCREW_MANAGER_PASSWORD`, `MAESTRO_BIN`.
   The `.env` file is never committed. Passwords are never written into the config, the run state or the report.
2. `ecocrew-qa init` asks a few questions (URL, city, customer, slot, payment choices) and writes `ecocrew.qa.config.json` (no secrets).
3. `ecocrew-qa doctor` checks your machine and phone. Fix every `✗`.

(`ecocrew-qa` is `node bin/ecocrew-qa.mjs` if you have not linked the package.)

## Commands
- `ecocrew-qa init [--yes]` set up or update your config.
- `ecocrew-qa doctor` check Node, adb, the phone, the apps, Maestro, your environment variables and Do Not Disturb.
- `ecocrew-qa preflight` read-only: wrong city, a still-open order, missing slot limit, a User App that needs its earlier order closed out.
- `ecocrew-qa run b2c [--yes] [--resume <runId>]` runs the flow. **It creates and changes sandbox data**; it asks before doing so unless you pass `--yes`. `--resume` continues a stopped run from its first unfinished step.

## What it does
Places an order as the customer, assigns the executive in the admin, runs the pickup (code, material, close) and the warehouse hand-over and unload in the apps, then has the customer confirm and rate. After each step both admin views are read and compared. Optional edge cases (wrong pickup code, missing order type, wrong unload code) are switched on in `init`.

## Results
Each run writes `runs/<runId>/`: `report.md` (first line says PASSED or FAILED at a step), `run_state.json` (order id, codes, stock before and after) and `maestro/<flow>/` (screenshots and logs).

## Not covered yet
B2B, eco store, serviceability, role editing, multiple warehouses; the rules "a customer cannot cancel after an executive is assigned" and "an executive cannot get a new order until the warehouse has unloaded". Paying the executive by UPI or Donation, and the customer choosing UPI, have not been run on a phone. The agent skill for Antigravity is in `skills/ecocrew-qa/SKILL.md`.

## Tests
`npm test` runs the unit tests (no phone or network needed).
