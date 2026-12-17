# Ecocrew QA plugin: what it is and how to use it

Written for Ecocrew staff: testers, product and operations. No coding needed to use it.

## In one sentence
A tester's assistant that checks the Web Admin (and, with a phone, the order flow across the User, Pickup and Warehouse apps) the same way every time, and hands back one report of what broke, with evidence.

## The problem it solves
After every release someone opens each admin page and clicks through the same checks: do lists add up, do forms refuse bad input, does each role see the right menus, does a pickup order travel from the customer to the executive to the warehouse and show the same numbers everywhere. That is hours of repeated clicking, and people skip parts when they are busy.

The plugin runs those checks for you:
- **65 checks ("chains")** across the Web Admin: B2B pickups, Eco store, serviceability, roles, settlements, warehouse stock, inward, outward, fleet, rate card, NGOs and more.
- **One command, one report.** You read what failed, not what passed.
- **Same result every time**, so a change in the result means something changed in the product.

## What you need
- The Web Admin address and a Super Admin login. That alone is enough.
- Optional: a sub-admin login (enables role checks); an Android phone with the SIT apps and Maestro (enables the order flow).
- Node 24 and the plugin installed (see the README).

## How to use it
1. **Install:** `/plugin marketplace add ssafridi-mantiqh/ecocrew-qa-plugin`, then `/plugin install ecocrew-qa@ecocrew-qa`.
2. **Set up once:** in `~/.ecocrew-qa/.env` (never committed) put `ECOCREW_ADMIN_URL`, `ECOCREW_SUPERADMIN_EMAIL` and `ECOCREW_SUPERADMIN_PASSWORD`. There is no default URL. Then run `ecocrew check` and fix any line marked with a cross. Other logins go in the same file (names in `.env.example`), or `ecocrew bootstrap --only subadmin,executive,manager` creates them on a sandbox.
3. **Run:**
   - one area: `ecocrew test warehouses` (`ecocrew list warehouses` says what it checks)
   - one check: `ecocrew test --id stock-summary-adds-up`
   - every area, read-only: `ecocrew test all` (over an hour today; prefer one area at a time)
4. **Read the report:** open `runs/<run id>/report.md`. Each failure says what was expected, what was found, and what to do next.
5. **File bugs:** `ecocrew bug` turns the failures into a `bugs.csv`.
6. **Order flows (need the phone):** `ecocrew order b2b` registers, approves and collects a business pickup. `ecocrew order b2c` places a test order through all three apps and checks the admin at every step. It creates test data, so it asks first. `--executive-payment Cash|UPI|Donation` and `--payout Donation|UPI` choose the payment variant.

## How to read a result
| Word | Meaning |
|---|---|
| pass | The check ran and found no problem |
| fail | A real difference between what is expected and what the product shows |
| skip | The check does not apply here (for example no stock to add up). Never counted as a failure |
| known | A defect already reported or work in progress; shown but does not fail the run |

Every verdict carries evidence (screens, numbers, network calls). If a step needs a person (for example uploading an ID proof), the tool stops and asks; it never decides that for you.

## What it has already found
- A pickup can show a negative received amount when the pickup charge is larger than the material value.
- A UPI payout fails with "The id provided does not exist", which blocks that customer's next order until an admin changes the payment mode.
- The User App total differs from the admin's received amount on a UPI order.
- Eco store has duplicate active products and a discounted price above the price.
- Several numeric fields accept negative or very large values with no message.
- The outward client balance differs between the list and the detail page.

## What it does not cover yet
Customer Support portal lists, serviceability boundary edge cases, the Warehouse App beyond its stock summary, the full business (B2B) order flow on the phone apps, and the UPI payout. The list is kept current in `skills/ecocrew-qa/SKILL.md`.

## Rules it follows
Live state over recorded state (it reads the admin, nothing is hard-coded to one city). Skipped is not failed. A human decides anything outward-facing or irreversible. Every verdict has evidence. Admin settings decide what the apps should do.

## Where things are
- `docs/CHAINS.md`: every check, what it connects and whether it changes data.
- `docs/archive/`: dated acceptance notes from earlier phases.
- `AGENTS.md`: how the code is organised, for engineers and coding agents.
