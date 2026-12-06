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
bash scripts/install-antigravity.sh     # npm install, npm link, agy plugin install
```
Keep that folder: the `ecocrew-qa` command links to it. Then open Antigravity in any workspace. Click a suggested prompt on the plugin's page under **Customizations > Installed**, or ask it to test your Web Admin URL. The plugin's rules point it at the skill by themselves, so you don't need to tell it to read anything.

**Codex, other agents, or no agent:**
```bash
git clone https://github.com/ssafridi-mantiqh/ecocrew-qa-plugin.git
cd ecocrew-qa-plugin
npm install
```
Open that folder in your agent and tell it: *"Read `skills/ecocrew-qa/SKILL.md` and follow it. Help me test the Web Admin at `<sandbox URL>`."* Without an agent, run the commands yourself, writing `node bin/ecocrew-qa.mjs` wherever the steps below say `ecocrew-qa`.

## 2. Set your password
Create the file `~/.ecocrew-qa/.env` (make the folder if it's missing) containing:
```
ECOCREW_SUPERADMIN_PASSWORD=<your password>
```
The other variable names are in `.env.example`: `ECOCREW_SUBADMIN_PASSWORD`, `ECOCREW_CUSTOMER_OTP`, `ECOCREW_EXECUTIVE_PASSWORD`, `ECOCREW_MANAGER_PASSWORD`, `MAESTRO_BIN`. You only need the ones for the logins you have.

**Never paste a password into a chat, a bug report or a commit.**

## 3. Configure and check
```bash
ecocrew setup --profile web    # asks for the admin URL and your login
ecocrew check --profile web    # fix every ✗ before going on
```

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
- A run ends by listing possible bugs and asking whether to save them. Say yes to get `runs/<runId>/bugs.csv`.
- For a bug you found by hand, run `ecocrew bug add`.
- Nothing is sent anywhere. You add the rows to your tab of the bug sheet. Priorities are suggestions, so check them.
- Before you file a bug, look at the matching admin setting. Slots, the pickup charge and `app_version` often explain an app difference.

## 7. Send feedback
Run `ecocrew feedback <runId>`. It bundles a run with passwords and device logs removed. Send it to the owner with anything that confused you.

## Good to know
- Executives and managers can't be deleted, only blocked. Don't create extras.
- The phone must be near the pickup address for the Pickup App.
- Some chains were written on the Kadapa setup. If one fails only because your city differs, tell the owner.
