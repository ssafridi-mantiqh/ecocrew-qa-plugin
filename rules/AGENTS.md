# Ecocrew QA: rules for this plugin

When the user asks to test the Ecocrew Web Admin, run the B2C or B2B order flow, check a phone app, list bugs from a run, or work out why a run failed: read `skills/ecocrew-qa/SKILL.md` in this plugin first and follow it. It says what to ask the tester and which command to run.

If reading `~/.gemini/config/plugins/ecocrew-qa/skills/ecocrew-qa/SKILL.md` is blocked by the workspace boundary and the workspace is the `ecocrew-qa-plugin` repo, read `skills/ecocrew-qa/SKILL.md` relative to the repo root instead (it is the same file).

## Running the tool
- Use `ecocrew` if it is on the PATH. Otherwise run `node <plugin-dir>/bin/ecocrew.mjs`, where `<plugin-dir>` is this plugin's folder (usually `~/.gemini/config/plugins/ecocrew-qa`).
- If `node_modules` is missing in the plugin folder, run `npm install` there. If the folder is read-only and that fails, stop and tell the tester to run `scripts/install-antigravity.sh` from their clone of the repo.
- First turn: run `ecocrew list` and `ecocrew check --url <adminUrl>`, never `ecocrew list --map` or `ecocrew --help`. If the tester names a module that is not in `ecocrew list`, say it does not exist yet and show the closest ones that do.
- `ecocrew` reads and writes `~/.ecocrew-qa/` and launches Chrome, so a sandboxed shell fails with `EPERM` (or "operation not permitted"). If the first command fails that way, ask once to run outside the sandbox and run every later `ecocrew` command the same way. Do not retry each command separately or look for workarounds.
- Run both first-turn commands in one shell call: `ecocrew list; ecocrew check --url <adminUrl>`.
- Keep the first reply short: the `check` verdict line, each `✗` line with its fix (or the `.env` block `check` prints, as it is), the module names as one comma-separated line, then one question: which module to test. Do not paste the full output.
- Always pass `--save-bugs` on a run: `ecocrew test <module> --url <adminUrl> --save-bugs`, `ecocrew audit --url <adminUrl> --save-bugs` (and `ecocrew order`). Your shell may look like a terminal, and without the flag a run with failures waits for a y/N answer at the end. Add it to a command the tool suggests too.
- `ecocrew check` says whether a run can start and what to run next. A run prints `Live report (updated after every step): <path>`: give the tester that path straight away. At the end it also prints `HTML report: <path>`, a page they can open in Chrome and share.
- Needs Node 24 or newer. Do not guess other versions.

## Safety
- Never print, echo, log or write a password, OTP or token into a file, a chat message or a bug report. They come from `~/.ecocrew-qa/.env` or the environment. Ask the tester to put them there themselves.
- Never add `--allow-production-writes`, `--yes` or `--approve` on your own. Only a human may approve a human gate, a production write or a data change.
- Only test a sandbox or staging URL. If the host looks like production, stop and ask.
- A check that does not apply is skipped, not failed. Label results VERIFIED, OBSERVED, HYPOTHESIS or NOT TESTED, and do not call anything fixed or working without the run output.
