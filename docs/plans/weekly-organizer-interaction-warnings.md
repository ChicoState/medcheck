# Implementation Plan: Weekly Organizer Interaction Warnings

## Overview

Add a non-blocking warning indicator to each scheduled medication occurrence
when the organizer detects a potential interaction with another medication
scheduled within the same interaction window. Both affected listings receive
an exclamation-point-in-triangle control. Activating the control reveals the
other medication, its scheduled time, the label-based finding, and the source
disclaimer. The feature must communicate a potential label match, never a
clinical diagnosis or a guarantee that a medication combination is unsafe.

Implementation status: implemented on the current branch. This document remains
the behavior contract and verification checklist for the feature.

The first implementation uses the existing cached product-label interaction
screening, evaluates same-day occurrences in the visible weekly organizer, and
uses a 24-hour candidate window. Warning details are inline and keyboard
accessible; they do not make a clinical safety determination.

## Current Codebase Context

- `backend/medications/interactions.py` performs the existing label-screening
  logic for a pair of medications.
- `backend/medications/views.py` exposes the authenticated medication and
  schedule APIs.
- `backend/medications/services.py` expands recurring doses into the visible
  seven-day organizer.
- `web/src/MedicationPages.tsx` renders scheduled dose cards and currently has
  a separate automatic saved-library interaction screening flow.
- `web/src/medications.ts` contains typed API contracts and request helpers.
- `docs/specs/medication-interactions.md` defines the existing label-match
  limitations and safety language.

## Proposed Behavior

### Interaction window

1. Compare scheduled occurrences, not only distinct medication names.
2. For the first implementation, treat two occurrences as candidates when
   they fall on the same organizer day and their scheduled times are within a
   server-defined window, recommended as 24 hours.
3. Evaluate recurring doses after weekly expansion, so every occurrence shown
   in the organizer can receive its own warning.
4. Do not infer a safe separation time, dose change, severity, or required
   action from the finding. The warning should say that label information may
   indicate a potential interaction and direct the user to a pharmacist or
   clinician.
5. Avoid duplicate warnings: one warning is attached to each side of a pair,
   with a stable occurrence key such as `doseId:dayOfWeek`.

### Warning content

Each affected dose occurrence should expose:

```json
{
  "occurrenceKey": "42:0",
  "doseId": 42,
  "dayOfWeek": 0,
  "medicationName": "Prometrium",
  "otherDoseId": 43,
  "otherMedicationName": "Estradiol Valerate",
  "otherTime": "08:00",
  "matchedTerm": "...",
  "labelText": "...",
  "sourceUrl": "...",
  "labelEffectiveDate": null,
  "disclaimer": "..."
}
```

The exact raw label text should be bounded and sanitized according to the
existing interaction contract. If several findings exist for one pair, group
them under one warning rather than rendering several identical icons.

### UI interaction

- Add an `interaction-warning` control to both dose cards in the affected
  pair.
- Use a real button with an accessible name, not hover-only text. Hover may
  reveal a short preview, but click and keyboard activation must open the full
  detail.
- The detail should identify both medications, both scheduled times, the
  calendar day, the label-match explanation, source link, and disclaimer.
- Keep the warning visually distinct from taken state and food guidance.
- If the interaction service fails, keep the medication organizer visible and
  show a non-blocking status message; do not imply that no warning means the
  combination is safe.

## Architecture Decisions

- Reuse the existing server-side label interaction service and its limitations;
  do not call the provider directly from React.
- Prefer one authenticated schedule response containing the expanded schedule
  plus `interactionWarnings`, rather than making one interaction request per
  dose card. This keeps the organizer deterministic and prevents duplicate
  provider traffic.
- Compute warnings from account-owned saved medications and account-owned
  schedule rows only. Never accept medication ownership or warning membership
  from the browser as authoritative.
- Cache pair-level label checks using the existing provider/cache boundary, but
  derive day/time occurrence warnings per schedule response.
- Do not add a database table for warnings in the first version. Warnings are
  derived data; the durable records remain schedules, doses, and saved
  medications.

## Ordered Task Breakdown

### Phase 1: Contract and domain logic

#### Task 1: Specify the warning contract

**Acceptance criteria:**

- [ ] Define the `interactionWarnings` response shape and the occurrence-key
      semantics.
- [ ] Define the interaction window and cross-day boundary behavior.
- [ ] Preserve the existing label-match disclaimer and no-safety-inference
      boundary.

**Verification:** Review the contract against the existing interaction spec and
the weekly recurrence behavior before coding.

**Dependencies:** None.

**Files likely touched:** `docs/specs/medication-interactions.md`, this plan.

**Estimated scope:** Small.

#### Task 2: Add pure occurrence-pair warning logic

**Acceptance criteria:**

- [ ] Pair only occurrences inside the configured time window.
- [ ] Attach symmetric warnings to both medication occurrences.
- [ ] Handle recurrence-expanded occurrences without duplicate warnings.
- [ ] Return no warnings for zero or one occurrence.

**Verification:** Unit tests for same-time, boundary-time, outside-window,
recurring, duplicate, and empty cases.

**Dependencies:** Task 1.

**Files likely touched:** `backend/medications/interactions.py` or a focused
service module; `backend/tests/medications/`.

**Estimated scope:** Medium.

### Checkpoint: Domain contract

- [ ] The warning contract is documented.
- [ ] Pure warning logic tests pass.
- [ ] No UI or database migration has been introduced yet.

### Phase 2: Authenticated API integration

#### Task 3: Add schedule warning serialization

**Acceptance criteria:**

- [ ] `GET /api/medications/schedule/` returns warnings alongside the expanded
      schedule, or a separately documented authenticated endpoint is selected.
- [ ] Warnings are derived only from the signed-in account’s saved library and
      schedule.
- [ ] Provider failures do not remove the schedule response; the API returns a
      bounded warning/error status that the UI can render safely.

**Verification:** Django API tests for ownership isolation, recurrence
expansion, warning symmetry, malformed/provider-failure behavior, and no
cross-account leakage.

**Dependencies:** Tasks 1–2.

**Files likely touched:** `backend/medications/services.py`,
`backend/medications/views.py`, `backend/medications/interactions.py`, tests.

**Estimated scope:** Medium.

#### Task 4: Add typed web API contracts

**Acceptance criteria:**

- [ ] Type the warning payload and occurrence key.
- [ ] Validate the response boundary so malformed warning data does not break
      the organizer.
- [ ] Keep the existing schedule API client behavior backward compatible while
      the feature is introduced.

**Verification:** Typecheck and focused client parsing tests.

**Dependencies:** Task 3.

**Files likely touched:** `web/src/medications.ts`, web tests.

**Estimated scope:** Small.

### Checkpoint: API integration

- [ ] Authenticated API tests pass.
- [ ] Account isolation is proven.
- [ ] Web types compile against the server contract.

### Phase 3: Organizer UI

#### Task 5: Render symmetric warning indicators

**Acceptance criteria:**

- [ ] Both affected dose cards show the warning icon.
- [ ] Unaffected cards show no warning icon.
- [ ] Recurrence-expanded occurrences use their own day-specific warning key.
- [ ] Warning controls do not interfere with edit, taken, or remove actions.

**Verification:** React/component tests for affected, unaffected, and repeated
occurrences; keyboard focus checks.

**Dependencies:** Task 4.

**Files likely touched:** `web/src/MedicationPages.tsx`, a focused warning
component if extraction is useful, `web/src/styles.css`.

**Estimated scope:** Medium.

#### Task 6: Add accessible warning details

**Acceptance criteria:**

- [ ] Clicking or pressing Enter/Space on the icon opens the explanation.
- [ ] The explanation names the other medication and scheduled time.
- [ ] Source and disclaimer are visible, and focus behavior is usable by
      keyboard and screen-reader users.
- [ ] Closing the detail returns focus to the warning control.

**Verification:** Browser tests for click, keyboard activation, close behavior,
multiple warnings, and narrow responsive layouts.

**Dependencies:** Task 5.

**Files likely touched:** warning component, `web/src/styles.css`, Playwright
tests.

**Estimated scope:** Medium.

#### Task 7: Handle loading and failure states

**Acceptance criteria:**

- [ ] The organizer remains usable while warnings load.
- [ ] A failed warning lookup shows a non-blocking, medically cautious message.
- [ ] A stale warning response cannot appear after the user changes account or
      schedule context.

**Verification:** Browser tests for delayed responses, provider failures,
reloads, and schedule edits.

**Dependencies:** Tasks 4–6.

**Files likely touched:** `web/src/MedicationPages.tsx`, API client, tests.

**Estimated scope:** Medium.

### Checkpoint: User flow

- [x] A pair of scheduled medications shows matching icons on both listings.
- [x] The details interaction is accessible without relying on hover.
- [x] Editing recurrence updates the warning locations with the schedule.
- [x] Existing drag/drop, edit, taken, removal, and interaction-screening flows
      still pass.

### Phase 4: Hardening and release readiness

#### Task 8: Security, privacy, and performance review

**Acceptance criteria:**

- [ ] No medication names, label bodies, or warning payloads are logged.
- [ ] Provider calls are deduplicated/cached and bounded.
- [ ] Warning text is rendered as text, not unsanitized HTML.
- [ ] Account ownership is enforced at every schedule and warning boundary.

**Verification:** Bandit/lint/type checks, API ownership tests, and a review of
provider request counts for a populated weekly schedule.

**Dependencies:** Tasks 3–7.

**Files likely touched:** backend interaction/service code, tests, docs.

**Estimated scope:** Medium.

#### Task 9: Full regression verification

**Acceptance criteria:**

- [ ] Backend tests, web tests, build, and Playwright suite pass.
- [ ] Existing interaction-screening disclaimers remain unchanged in meaning.
- [ ] The feature is documented as label-based potential-warning behavior, not
      clinical decision support.

**Verification:** Run the repository commands from `AGENTS.md` and perform a
manual authenticated organizer walkthrough.

**Dependencies:** Tasks 1–8.

**Files likely touched:** documentation and test fixtures as needed.

**Estimated scope:** Small.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Label match is mistaken for clinical certainty | High | Use existing disclaimer, neutral “potential interaction” wording, and source links; never infer severity or action. |
| One pair produces duplicate icons across recurrence instances | Medium | Use `doseId:dayOfWeek` occurrence keys and deduplicate pair findings per occurrence. |
| Provider calls grow with the number of schedule entries | High | Cache pair-level checks and compute occurrence mapping locally. |
| Warning details expose another account’s schedule | High | Derive all schedule and saved-medication data from the authenticated user. |
| Weekly recurrence has ambiguous cross-week behavior | Medium | Define anchor/date semantics before implementation; keep the first contract limited to the visible weekly organizer if necessary. |
| Warning controls conflict with dose actions | Medium | Use separate buttons, explicit labels, and component-level interaction tests. |

## Open Questions

1. Should the initial window be 24 hours, same calendar day, or a narrower
   configurable duration?
2. Should warnings span Sunday-to-Monday across the weekly boundary?
3. Should a warning show only when the existing label-screening MVP finds a
   text match, or should a future licensed DDI provider be required before
   calling it an interaction warning?
4. Should warning details show the full matched label excerpt or only a short
   excerpt with a source link?
5. Should the warning icon be shown when the interaction check fails, or should
   the UI show a separate “could not check” status?
6. Does persistent dismissal/snoozing belong in scope, or should warnings
   always remain visible whenever the schedule pair qualifies?
