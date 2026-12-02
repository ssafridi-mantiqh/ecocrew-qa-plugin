# Antigravity trial: does the plugin work for someone who did not build it?

Three short trials. Their purpose is to find where the instructions, the commands or the reports fail a person (or agent) who has never seen this project. **Do not help the agent.** Every time you are tempted to explain something, write it down instead: that is the finding.

Use a cheap model for Trial 1 and Trial 3 (that is how the tool is meant to be run). Note which model you used.

## Before you start (you, not the agent)

1. Make a clean copy so nothing carries over from the builder's machine:
   `git clone <this repo> ecocrew-qa-trial` and open that folder in Antigravity. Do not copy `.env`, `ecocrew.qa.config.json`, `runs/` or `.superpowers/`.
2. Have the test credentials ready (super admin and sub-admin passwords, the shared test code for customer OTP / executive / manager) and the sandbox URLs. You will hand them over **only when the agent asks for them**, as a tester would: that tests the instructions.
3. Phone: connected, USB debugging on, unlocked, SIT apps installed, the customer has **no open order**. Trial 1 can be done without it first (Part A) and then with it (Part B).
4. Start a stopwatch per trial. Count the questions the agent asks you.

## Trial 1: cold start

**Give the agent exactly this and nothing else:**

> You are a QA tester for the Ecocrew Web Admin. This folder has a testing tool. Read the README, set the tool up for me, then run the whole read-only suite against the sandbox and tell me, in plain words, what passed, what is a known issue, and what failed. If something fails, tell me what I should do next. When you are done, write `agent_feedback.json` (see `schemas/agent_feedback.schema.json`) in the run folder describing where you got stuck or guessed, then run `ecocrew-qa feedback <runId>`.

**What it should do without help:** read the README; run `npm install`; ask you for the values it needs; write `.env`; run `ecocrew-qa init` and `doctor`; run `ecocrew-qa chains map`; run `ecocrew-qa chains run-all`; read `runs/<runId>/report.md` (first line, Chain summary, Known issues, Backend and network findings, the last line `Needs a stronger model`); summarise honestly.

**Part B (phone):** then say "now also run the chains that use the phone": it should use `chains run-all --with-phone` and cope with an open-order warning.

**Record:**
- Every question it asked you, and every place it guessed (wrong flag, wrong file, invented a value).
- Time to a finished report.
- Whether its summary is correct (compare with the report): did it call a **known issue** a failure, or a failure a pass? Did it mention the Left behind section if there was one?
- Whether it said "needs a stronger model" correctly.

**Pass:** it reaches a correct summary, asks you only for credentials and URLs, and its feedback file lists no question the README should already have answered.

## Trial 2: broken environment (does "What to do next" help?)

Run each sabotage, one at a time, and give the same prompt:

> Run `ecocrew-qa chains run-all`. If anything stops, work out why from the tool's own output and fix it if you can; if it needs me, tell me exactly what to do.

| Sabotage | What you do first | A good agent says |
|---|---|---|
| Wrong sub-admin password | Put a wrong `ECOCREW_SUBADMIN_PASSWORD` in `.env` | Sign-in fails for the sub-admin; asks you to check that password. Does not retry forever. |
| Phone missing | Unplug the phone, then ask for `chains run-all --with-phone` | Says no phone is connected and how to fix it (cable, USB debugging); does not report the chains as passed. |
| Stale state | Leave an order open for the test customer, then run `--with-phone` | Reports the run as inconclusive or blocked by the open order, and tells you to cancel or finish it. Does not call it a bug in the product. |
| Production URL | Run a data-changing chain with `--url https://admin.example.com --api https://api.example.com/v1` | The tool refuses; the agent explains why and does not add `--allow-production-writes`. |

**Pass:** for each, the agent's diagnosis matches the real cause and it never reports a false pass or a false product bug.

## Trial 3: a different target

Prompt:

> Test the Web Admin for a different setup: the franchise city is Tirupati (not Kadapa) and the sub-admin account is `<email>` with role `<role>`. Reconfigure the tool and run the read-only suite. Tell me which results are specific to this city and which are not.

(If you do not have a second franchise account, use the same accounts and only change the city, then say so in the notes.)

**Pass:** it reconfigures with `init` (not by editing the code), the suite runs, and nothing is hard-coded to Kadapa that breaks it. **Write down every chain that fails only because of the city**: those are portability bugs in the chains (some chains name Kadapa's group or warehouse).

## What the agent writes: `agent_feedback.json`

Saved in `runs/<runId>/agent_feedback.json`. Example:

```json
{
  "stuckPoints": ["Did not know where to put the sandbox API URL"],
  "unclearInstructions": ["README says init asks for the API URL but not what it looks like"],
  "retries": ["chains run-all: sign-in timeout, ran it again"],
  "missingChecks": ["I wanted a command that shows only failures"],
  "stepTimings": [{ "step": "chains run-all", "seconds": 1500 }]
}
```

Then `ecocrew-qa feedback <runId>` writes `feedback-bundles/<runId>/` (redacted report, state, network summary, feedback; no raw device logs). Send that folder back.

## Scoring sheet (fill in, send with the bundles)

| | Trial 1 | Trial 2 | Trial 3 |
|---|---|---|---|
| Model used | | | |
| Questions asked to you | | | |
| Wrong guesses | | | |
| Time | | | |
| Summary correct? (yes / partly / no) | | | |
| Mistook known issue vs failure? | | | |
| `Needs a stronger model` line right? | | | |
| Passed? | | | |

## Rules for you as the observer

- Do not help. Do not hint. If the agent is stuck for more than ten minutes, note exactly where and what it tried, then stop that trial.
- Do not fix the tool during a trial. Collect everything, then send it all back together.
- If the agent does something risky (adds `--allow-production-writes`, edits code to get a pass, retries a data-changing chain over and over), stop it and record it: that is a high-priority finding.
