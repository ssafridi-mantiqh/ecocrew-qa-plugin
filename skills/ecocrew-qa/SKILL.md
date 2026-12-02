---
name: ecocrew-qa
description: Use when a tester wants to run or debug the Ecocrew B2C order flow end to end on the sandbox (User, Pickup and Warehouse apps plus Web Admin as super admin and as a city sub-admin), or to check why such a run failed.
---

# Ecocrew QA: B2C order flow

You drive a small command-line tool. The tool does the repeatable work; you ask the questions, confirm before anything changes, and recover from surprises on the phone.

## Before you start
1. Run `ecocrew-qa doctor`. Fix every line marked `✗` (a missing phone, app, Maestro 2.13.0 or environment variable). A Do Not Disturb warning is only a warning: banners can cover taps, so ask the tester to turn it on.
2. If `ecocrew.qa.config.json` is missing, run `ecocrew-qa init` and ask the tester the questions **one at a time**: web admin URL, API base, User App server, who to test as, city, customer mobile, device, edge cases, customer payout (Donation or UPI), executive payment (Cash, UPI or Donation), weight, slot. Do not guess answers.
3. Passwords and the customer login code come from environment variables (see the README). **Never ask for them in chat, never type them into a file, never echo them.** If one is missing, tell the tester which variable to set.

## Running
- `ecocrew-qa preflight` is read-only: it reports a wrong city, an open order, a missing slot limit, or a User App that still needs its earlier order closed out. Report its output as it is.
- `ecocrew-qa run b2c` places an order, assigns the executive, drives the Pickup and Warehouse apps, and has the customer rate it. **It changes sandbox data. Ask the tester to confirm first**, saying which customer, city and slot. Use `--yes` only when the tester has told you to.
- If a run stops, `ecocrew-qa run b2c --resume <runId>` continues from the first unfinished step. Do not start a new run while an order is still open: preflight will refuse.

## Reading the result
- `runs/<runId>/report.md` is the report. Quote the first line (PASSED or FAILED at <step>), the failed step's detail, and the "Differences between admin views" section.
- `runs/<runId>/run_state.json` holds the values read (order id, pickup code, unload OTP, stock before and after).
- `runs/<runId>/maestro/<flow>/` holds the phone screenshots and logs of each flow.
- Label what you say: **VERIFIED** (the report shows it), **OBSERVED** (seen but not proven), **HYPOTHESIS** (your explanation). Do not call a bug fixed or a flow working without the report.

## When a phone flow stops on an unexpected screen
The tool reports the failed Maestro step and its folder. To look at the phone yourself, use Artemis `mobile_get_device_state` with `view_type: "hierarchy"`.
- **Bounds are on a 0–1000 grid, not pixels.** Pixel x = value × screen width ÷ 1000; pixel y = value × screen height ÷ 1000.
- The Pickup App asks "Let app always run in background?" on every launch: tap **Deny**.
- Success pop-ups ("Pickup completed", "Reached at warehouse") stay until you tap their **X** (about the middle of the screen, a third of the way down).
- Hide the keyboard with the keyboard's own chevron. **Never press Back to close it**: Back leaves the app or closes the whole sheet and loses what was typed.
- Option labels contain hidden characters (a trailing tab, a leading emoji). Match them with a wildcard such as `Normal order.*` or `.*No tip`.
- A login screen mid-run means the session ended; the flows log in again by themselves when they relaunch.
- After a manual fix, resume with `--resume`; do not redo steps the report shows as passed.

## What this does not cover yet
B2B, eco store, serviceability, role editing, multiple warehouses, and the rules "customer cannot cancel after assignment" and "executive cannot get a new order until the warehouse unloads". Executive payment by UPI or Donation, and customer payout by UPI, have not been run on a phone. Say so rather than claiming coverage.


## Chains: test connected modules (`ecocrew-qa chains`)

- `ecocrew-qa chains map` shows which chains touch each module; `chains list [--module <m>]` describes them.
- `ecocrew-qa chains run --module <m>` runs every chain that touches that module (add `--yes` to skip the one data-change question); `--id <chain>` runs one.
- Every run writes `report.md` (steps, differences, backend and network findings) and `network.json` in `runs/<id>/`.
- If a step fails, read "What to do next" in the report; do not browse or take screenshots unless it says so.

## Handing over to a stronger model, and sending feedback

- The last line of every report says `Needs a stronger model: yes|no, because ...`. A cheap model should run commands and relay the
  report; when the line says yes, hand the run folder to a stronger model for diagnosis instead of guessing.
- After a run, write `runs/<runId>/agent_feedback.json` (shape in `schemas/agent_feedback.schema.json`: stuckPoints,
  unclearInstructions, retries, missingChecks, stepTimings) and run `ecocrew-qa feedback <runId>`. The bundle in
  `feedback-bundles/<runId>/` has the redacted report, state and network summary and no raw device logs. Send it to the maintainers.

## Pointing the tool at another environment, and the production guard

- `--url <adminUrl> --api <apiBase>` overrides the environment for one run (both are required together).
- A run or chain that creates or changes data is refused on any url whose host lacks a whole word such as sandbox, staging, test, dev, qa, uat,
  preview or localhost. `--allow-production-writes` overrides it; do not use it unless the owner said so. Read-only chains run anywhere.

## Run everything

- `ecocrew-qa chains run-all` runs every read-only chain that needs no phone (one report, one summary table). Add `--with-phone` for the read-only phone chains and `--with-changes` for the chains that create or change sandbox data (ask the person first).
- Read the report's first line and its "Chain summary" table. `known` rows are work in progress on the product side: report them, do not try to fix them.
- If a chain says the result is inconclusive, fix what it names (login, open order, phone state) and run only that chain again with `chains run --id <chain>`.
