# SKP School OS 2.0 — Human Reviewer Instructions (HR & Transport)

Use these instructions alongside [`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md) (kept blank until completed by the responsible school staff member).

## Rules Before Starting

- **Do NOT test on real students or staff data on hosted staging.** Run the steps in an isolated test environment with synthetic accounts (ask the technical lead for the isolated URL, or run locally with `tools/mobile/seed-isolated-n25.mjs` and a unique `RUN_MARKER`).
- **Do NOT share passwords, MFA codes, or screenshots showing personal details** in chat or public tickets.
- Record **Observed Result**, **Reviewer Name**, **Date**, and **Decision** (`PASS` / `FAIL` / `DEFER`) directly on [`phase8-hr-transport-acceptance.md`](phase8-hr-transport-acceptance.md).

## HR Reviewer (`hr_enabled = true`, `/staff/hr`)

1. Sign in with your HR account and MFA code. Confirm you see HR screens without database errors.
2. Convert one approved synthetic applicant twice — confirm **exactly one** employee record is created.
3. Upload one sample private document metadata record — verify another staff role cannot open it.
4. Preview the exit checklist for a dual-role employee who is also a parent/guardian — confirm **Employment role = Revoke** and **Guardian link = Preserve**.
5. Complete the exit and verify staff access ends while guardian child access remains active.
6. Have a teacher without HR permission visit `/staff/hr` and verify access is denied (`403`).

## Transport Reviewer (`transport_enabled = true`, `transport_location_enabled = false`, `/staff/transport`)

1. Sign in as Transport Manager. Add one vehicle, one stop, and one route with capacity `1`. Reload to confirm persistence.
2. Attempt to assign two students to that single seat — confirm **only one** succeeds.
3. Open a trip, board the assigned student, and attempt to close the trip early — confirm closure is blocked (`409`).
4. Record the verified drop and close the trip. Repeat the drop action to confirm zero duplicates or errors.
5. Confirm **live GPS/location tracking remains OFF** (`403` on location ping; manual status only shown to family).
6. Have an unauthorised staff role visit `/staff/transport` and verify access is denied (`403`).
