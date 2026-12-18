# Ecocrew QA plugin: setup and first run

Share this with anyone who will use the plugin, whatever agent they use. The Claude Code route is tested. The Antigravity install and the Codex route have not been run on a real machine yet.

It tests the Ecocrew Web Admin, and optionally the User, Pickup and Warehouse phone apps. It writes a report and a bug list. A Super Admin login is enough to start.

## You need
- Read access to the private GitHub repo `ssafridi-mantiqh/ecocrew-qa-plugin`. Ask the owner if the link doesn't open.
- Node 24 or newer, and Google Chrome.
- A **sandbox or staging** Web Admin URL and a Super Admin password. Never use production.
- Phone testing only: an Android phone with USB debugging, `adb`, Maestro 2.13.0, and the SIT builds of the three apps.

## 1. Install

**Claude Code:** run `/plugin marketplace add ssafridi-mantiqh/ecocrew-qa-plugin`, then `/plugin install ecocrew-qa@ecocrew-qa`.

**Antigravity:**
```bash
git clone https://github.com/ssafridi-mantiqh/ecocrew-qa-plugin.git
cd ecocrew-qa-plugin
bash scripts/install-antigravity.sh     # npm install, npm link, agy plugin install (or a copy into ~/.gemini/config/plugins when agy is missing)
```
Keep that folder: the `ecocrew` command links to it. Then open Antigravity in any workspace. Click a suggested prompt on the plugin's page under **Customizations > Installed**, or ask it to test your Web Admin URL. The plugin's rules point it at the skill by themselves, so you don't need to tell it to read anything.

**Codex, other agents, or no agent:**
```bash
git clone https://github.com/ssafridi-mantiqh/ecocrew-qa-plugin.git
cd ecocrew-qa-plugin
npm install
```
Open that folder in your agent and tell it: *"Read `skills/ecocrew-qa/SKILL.md` and follow it. Help me test the Web Admin at `<sandbox URL>`."* Without an agent, run the commands yourself, writing `node bin/ecocrew.mjs` wherever the steps below say `ecocrew`.

## 2. Your admin URL and logins
Create the file `~/.ecocrew-qa/.env` (make the folder if it's missing) containing at least:
```
ECOCREW_ADMIN_URL=<your sandbox or staging Web Admin URL>
ECOCREW_SUPERADMIN_EMAIL=<your Super Admin email>
ECOCREW_SUPERADMIN_PASSWORD=<your password>
```
There is **no default URL**. Nothing runs until `ECOCREW_ADMIN_URL` is set here, saved with `ecocrew setup --url <url>`, or given as `--url <url>`. A value in `.env` wins over the saved config, and `--url` / `--env` / `--city` win over both.

Other names are in `.env.example`. You only need the ones for the logins you have:

| Login | Variables |
|---|---|
| City | `ECOCREW_CITY` |
| Sub-admin (role checks) | `ECOCREW_SUBADMIN_EMAIL`, `ECOCREW_SUBADMIN_ROLE`, `ECOCREW_SUBADMIN_PASSWORD` |
| User App customer (phone) | `ECOCREW_CUSTOMER_MOBILE`, `ECOCREW_CUSTOMER_OTP` |
| Pickup executive (phone) | `ECOCREW_EXECUTIVE_MOBILE`, `ECOCREW_EXECUTIVE_PASSWORD` |
| Warehouse manager (phone) | `ECOCREW_MANAGER_MOBILE`, `ECOCREW_MANAGER_PASSWORD` |
| Maestro, if not on your PATH | `MAESTRO_BIN` |

Don't have a sub-admin, executive or manager login? On a sandbox or staging URL the plugin can create them for you from the Super Admin. See step 3.

**Never paste a password into a chat, a bug report or a commit.**

## 3. Check, and fill in missing logins
```bash
ecocrew check                           # fix every ✗ before going on; "target" needs the URL and Super Admin email
ecocrew check roles                     # also what each roles check still needs (a login, a mobile, a password)
```
If you'd rather save the URL and email in the config than in `.env`: `ecocrew setup --profile web --url <url> --email <super admin email> [--city <city>]`.

When `check` names a login you don't have, either put your own in `.env` (table above), or let the plugin create it:
```bash
ecocrew bootstrap --city <city> --only subadmin,executive,manager [--warehouse <name>] [--admin-role <role>]
```
It creates `QA-` accounts, asks before it creates anything, and adds them to `~/.ecocrew-qa/.env` without changing a value you already set. It refuses production URLs. Executives and managers can't be deleted afterwards, only blocked, so create only the ones you need. The User App customer can't be created: set `ECOCREW_CUSTOMER_MOBILE` and `ECOCREW_CUSTOMER_OTP` yourself.

## 4. First run
```bash
ecocrew list           # the modules you can test (groups, roles, rate-card, ...)
ecocrew test groups    # one module's journeys: change something, then check every screen agrees
ecocrew test all       # every module's read-only journeys, no phone, changes nothing
ecocrew audit          # then the whole admin (slower): titles, refresh, forms, filters, search, access
```
Read the report in `~/.ecocrew-qa/runs/<runId>/`. A check that doesn't apply to your setup is **skipped** with a reason. That is not a failure.

## 5. Only when you mean to
- `ecocrew order b2c` and `ecocrew order b2b` place real orders on the sandbox. They need a phone, they change data, they ask first, and they won't start while an order is open.
- `--with-changes` adds checks that create or change data and then clean up.
- `--with-phone` adds the read-only phone checks. Turn on Do Not Disturb first.
- Don't use `--yes` or `--allow-production-writes` unless the owner has told you to.

## 6. Log bugs
- A run ends by listing possible bugs. On a terminal it asks whether to save them: say yes to get `runs/<runId>/bugs.csv`. Run from an agent (no terminal, or `ECOCREW_NON_INTERACTIVE=1`), it saves the file without asking. `--save-bugs` / `--no-save-bugs` decide either way, and `ecocrew bug --from <runId>` writes it later.
- For a bug you found by hand, run `ecocrew bug add`.
- Nothing is sent anywhere. You add the rows to your tab of the bug sheet. Priorities are suggestions, so check them.
- Before you file a bug, look at the matching admin setting. Slots, the pickup charge and `app_version` often explain an app difference.

## 7. Send feedback
Run `ecocrew feedback <runId>`. It bundles a run with passwords and device logs removed. Send it to the owner with anything that confused you.

## Good to know
- Executives and managers can't be deleted, only blocked. Don't create extras.
- The phone must be near the pickup address for the Pickup App.
- Some chains were written on the Kadapa setup. If one fails only because your city differs, tell the owner.
