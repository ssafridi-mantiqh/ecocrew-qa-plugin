# Slice 1 (B2C runner) acceptance, 2026-12-01

Environment: Ecocrew sandbox, city Kadapa, customer Shahid, one Android phone. 139 unit tests pass (`npm test`).

| Area | Result | Evidence |
|---|---|---|
| Full order, placed to 5-star close-out, both admin views compared | PASS (VERIFIED) | Order 6bab3ca5…: finished across resumed runs run-20261201151403-bc95a3, -151620-a76009, -152403-c01eb8. No differences between super-admin and sub-admin views; stock +5 kg Plastic, +₹40 |
| Resume from a stopped run without placing a duplicate order | PASS | firstUnfinished; three resumes in this order |
| Recovery from a wiped or expired admin session | PASS | test hook clearing cookies before assign and before pickup-trip |
| Refusal when an earlier order is open | PASS | preflight |
| Declined confirmation changes nothing | PASS | confirm flow |
| Secret scan of run folders | PASS | passwords and tokens redacted |
| Edge-cases run (`run.edgeCases: true`) | NOT RUN | needs a second sandbox order; waiting for approval |
| Wrong-city re-demonstration | NOT RUN | covered by unit tests only |

## Not covered (NOT TESTED)
- UPI/Donation executive payment and customer UPI payout.
- Assign semantics were verified live only in part.
- Negative business rules (cancel after assignment, assign while unload pending, payout visibility).

## Observations (OBSERVED, not fixed)
- User App breakdown shows ₹40 without the ₹30 pickup charge, while admin shows received ₹10.
- Admin "Pickup images: No images" despite a photo being taken.
- Internal-looking push "order_placed · New order…" on the customer phone.
- Phone Do Not Disturb is off (doctor warns only).
- Run folders contain raw Maestro device logs.
