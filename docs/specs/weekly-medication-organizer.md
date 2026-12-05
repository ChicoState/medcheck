# Weekly Medication Organizer Specification

## Objective

Add a weekly, pill-organizer-inspired schedule to the authenticated My
Medication page. A user can select any day to reveal the medicines scheduled
for that day, including the dose time and whether each medicine should be taken
with food.

The schedule is persisted per authenticated account through the Django API.
New accounts receive the current prototype schedule the first time the
organizer loads. Saved medications can be dragged to a day, then configured
and edited through the schedule dialog.

## Interaction and Accessibility

- Show seven day compartments in a responsive horizontal organizer.
- Each day is a keyboard-accessible button with its weekday and date.
- Selecting a day expands a details panel below the organizer.
- The details panel lists medicine name, time, and food instruction.
- The selected day is announced through `aria-pressed` and a visible heading.
- The empty-day state explains that no doses are scheduled.
- Saved medication links are draggable; dropping one on a day opens a dialog
  for time, icon, color, recurrence, and dose-reminder settings.
- Clicking a scheduled dose opens the same dialog. A dose can be marked taken
  for the current browser session or removed after confirmation.
- Recurrence is expanded from the selected anchor day across the visible week:
  every 1 day appears on all seven days, while every 2 days from Monday
  appears on Monday, Wednesday, Friday, and Sunday. Editing a recurrence
  refreshes the week and removes days that no longer match.

## Testing Strategy

Playwright covers selecting a day, dragging a saved medication into the
organizer, configuring and editing a dose, marking it taken, and removing it.
Backend tests cover authentication, persistence, account isolation, input
validation, and schedule-dose mutations. The live account browser test
verifies the schedule is still present after a reload.

## Boundaries

- Always keep the schedule local, responsive, and keyboard accessible.
- Ask before adding imports, integrations, persistent dose completion, or real
  medication data.
- Never store or log real patient or medication data in this prototype.

## Success Criteria

- Authenticated users see the organizer at the bottom of My Medication.
- Clicking a day reveals that day’s schedule details.
- The details include medication name, time, and food guidance.
- A saved medication can be configured by dragging it onto a day and can be
  edited or removed from that day.
- Invalid schedule input cannot create or mutate a dose outside the signed-in
  account’s saved medication library.
- The organizer passes formatting, linting, type checking, unit tests, build,
  and browser tests.
