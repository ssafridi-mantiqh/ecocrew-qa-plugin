# Tester handoff message

The message to send a new tester. Written for QA testers who have Claude Code and a sandbox login. Fill in the name at the end. For other agents (Antigravity, Codex), step 1 differs: see the README.

---

**Subject: Ecocrew QA plugin: ready to try**

Hi,

The Ecocrew QA plugin tests the Web Admin for you and, if you have a phone, the User, Pickup and Warehouse apps too. It follows one change across connected modules, such as "change a role, does the sub-admin's sidebar change?". It also writes a report and a bug list. A Super Admin login is enough to start.

**Before you start**
- You need read access to the GitHub repo `ssafridi-mantiqh/ecocrew-qa-plugin`. It's private, so ask me if the link doesn't open.
- You need Node 24 or newer, Google Chrome, and Claude Code.
- You need a **sandbox or staging** Web Admin URL and a Super Admin password. Don't use production.

**Setup (about 5 minutes)**
1. In Claude Code, run `/plugin marketplace add ssafridi-mantiqh/ecocrew-qa-plugin`, then `/plugin install ecocrew-qa@ecocrew-qa`.
2. Copy `.env.example` to `.env` and put your Super Admin password in `ECOCREW_SUPERADMIN_PASSWORD`. Never paste a password into a chat, a file or a bug report.
3. Run `ecocrew-qa init --profile web`. It asks for the admin URL and your login, and writes your config. Neither goes into git.
4. Run `ecocrew-qa doctor --profile web`. Fix any ✗ before you go on.

**Your first run**
- `ecocrew-qa run all` runs every read-only check that needs no phone. It changes nothing.
- `ecocrew-qa run` on its own shows a menu. You can pick one module, such as `groups`, `roles` or `rate-card`.
- Read the report. A check that doesn't apply to your setup is **skipped** with a reason. That is not a failure.

**Only when you mean to**
- `run b2c` and `run b2b` place real orders on the sandbox and need a phone with adb, Maestro 2.13.0 and the SIT builds of the apps. They change data, they ask first, and they won't start while an order is open.
- `--with-changes` adds checks that create or change data. They clean up after themselves.
- Don't use `--yes` or `--allow-production-writes` unless I've told you to.

**Logging bugs**
- At the end of a run it lists the possible bugs and asks "Save them to a bugs file?". Say yes to get `runs/<runId>/bugs.csv`.
- If you find something by hand, run `ecocrew-qa bug add`. It asks a few questions and saves the row to `runs/manual-bugs.csv`.
- Nothing is sent anywhere. You add the rows to your tab of the bug sheet. Priorities are only suggestions, so check them.
- Before you file a bug, look at the matching admin setting. Many app differences follow a setting such as slots, the pickup charge or `app_version`.

**What to send back**
Run `ecocrew-qa feedback <runId>`. It bundles a run with passwords and device logs removed. Send me that, plus anything that confused you or any check you think is wrong.

**Known limits**
- The phone flows need the phone near the pickup address. Turn on Do Not Disturb first.
- Executives and managers can't be deleted, only blocked. Don't create extra ones.
- Some chains were written on the Kadapa setup. If one fails only because your city is different, tell me.

Thanks,
Shahid
