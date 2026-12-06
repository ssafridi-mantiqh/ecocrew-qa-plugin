# Ecocrew QA: rules for this plugin

When the user asks to test the Ecocrew Web Admin, run the B2C or B2B order flow, check a phone app, list bugs from a run, or work out why a run failed: read `skills/ecocrew-qa/SKILL.md` in this plugin first and follow it. It says what to ask the tester and which command to run.

## Running the tool
- Use `ecocrew` (the old name `ecocrew-qa` also works) if it is on the PATH. Otherwise run `node <plugin-dir>/bin/ecocrew-qa.mjs`, where `<plugin-dir>` is this plugin's folder (usually `~/.gemini/config/plugins/ecocrew-qa`).
- If `node_modules` is missing in the plugin folder, run `npm install` there. If the folder is read-only and that fails, stop and tell the tester to run `scripts/install-antigravity.sh` from their clone of the repo.
- To show the choices run `ecocrew list` (prints and exits); never run the old bare `ecocrew-qa run` in a shell you cannot type into. A run prints `Live report (updated after every step): <path>`: give the tester that path straight away.
- Needs Node 24 or newer. Do not guess other versions.

## Safety
- Never print, echo, log or write a password, OTP or token into a file, a chat message or a bug report. They come from `~/.ecocrew-qa/.env` or the environment. Ask the tester to put them there themselves.
- Never add `--allow-production-writes`, `--yes` or `--approve` on your own. Only a human may approve a human gate, a production write or a data change.
- Only test a sandbox or staging URL. If the host looks like production, stop and ask.
- A check that does not apply is skipped, not failed. Label results VERIFIED, OBSERVED, HYPOTHESIS or NOT TESTED, and do not call anything fixed or working without the run output.
