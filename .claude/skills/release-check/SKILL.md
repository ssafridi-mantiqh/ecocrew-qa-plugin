---
name: release-check
description: Check the plugin is ready to share with testers (tests, fresh clone, version match, no secrets or personal data tracked). Run before telling testers to update.
disable-model-invocation: true
---

Run `bash .claude/skills/release-check/check.sh` from the repo root and report each line as VERIFIED (the script printed OK) or failed, with the exact output. Do not fix, commit or push anything unless the owner asks.

Then, by hand, state what the script cannot check: the phone flows and live data-changing runs (NOT TESTED unless you ran them), and that each tester needs GitHub read access while the repo is private.
