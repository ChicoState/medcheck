import { FormEvent, useEffect, useState } from "react";
import {
  SavedMedication,
  ScheduleDoseInput,
  ScheduledMedicine,
} from "./medications";

const icons: {
  value: ScheduledMedicine["icon"];
  label: string;
  glyph: string;
}[] = [
  { value: "pill", label: "Pill", glyph: "◐" },
  { value: "injection", label: "Injection", glyph: "⌁" },
  { value: "liquid", label: "Liquid", glyph: "◒" },
];

const colors: { value: ScheduledMedicine["color"]; label: string }[] = [
  { value: "red", label: "Red" },
  { value: "orange", label: "Orange" },
  { value: "yellow", label: "Yellow" },
  { value: "green", label: "Green" },
  { value: "blue", label: "Blue" },
  { value: "indigo", label: "Indigo" },
  { value: "violet", label: "Violet" },
  { value: "black", label: "Black" },
  { value: "silver", label: "Silver" },
  { value: "gold", label: "Gold" },
  { value: "pink", label: "Pink" },
  { value: "rainbow", label: "Rainbow" },
];

type ScheduleDialogProps = {
  medicine: SavedMedication | ScheduledMedicine;
  dayName: string;
  dayOfWeek: number;
  emailReminders: boolean;
  onClose: () => void;
  onSave: (
    values: Omit<ScheduleDoseInput, "name"> & { emailReminders: boolean },
  ) => Promise<void>;
};

export function ScheduleDialog({
  medicine,
  dayName,
  dayOfWeek,
  emailReminders,
  onClose,
  onSave,
}: ScheduleDialogProps) {
  const scheduled = "timeValue" in medicine ? medicine : null;
  const medicineName =
    "displayName" in medicine ? medicine.displayName : medicine.name;
  const [time, setTime] = useState(scheduled?.timeValue ?? "08:00");
  const [icon, setIcon] = useState<ScheduledMedicine["icon"]>(
    scheduled?.icon ?? "pill",
  );
  const [color, setColor] = useState<ScheduledMedicine["color"]>(
    scheduled?.color ?? "green",
  );
  const [recurrenceInterval, setRecurrenceInterval] = useState(
    String(scheduled?.recurrenceInterval ?? 1),
  );
  const [recurrenceUnit, setRecurrenceUnit] = useState<
    ScheduledMedicine["recurrenceUnit"]
  >(scheduled?.recurrenceUnit ?? "weeks");
  const [sendEmail, setSendEmail] = useState(emailReminders);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => setSendEmail(emailReminders), [emailReminders]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const interval = Number(recurrenceInterval);
    if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
      setError("Enter a recurrence between 1 and 365.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave({
        dayOfWeek,
        time,
        icon,
        color,
        recurrenceInterval: interval,
        recurrenceUnit,
        emailReminders: sendEmail,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop">
      <div
        className="schedule-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-dialog-title"
      >
        <div className="schedule-dialog-heading">
          <div>
            <p className="section-label">
              {scheduled ? "Update dose" : "New dose"}
            </p>
            <h2 id="schedule-dialog-title">
              {scheduled
                ? "Edit scheduled medication"
                : `Schedule ${medicineName}`}
            </h2>
          </div>
          <button
            className="dialog-close icon-button"
            type="button"
            aria-label="Close schedule dialog"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <p className="schedule-dialog-day">
          {medicineName} · {dayName}
        </p>
        {error && (
          <p className="page-error" role="alert">
            {error}
          </p>
        )}
        <form className="schedule-form" onSubmit={submit}>
          <label htmlFor="schedule-medication">Medication</label>
          <input
            id="schedule-medication"
            value={medicineName}
            readOnly
            aria-readonly="true"
          />

          <label htmlFor="schedule-time">Time to take</label>
          <input
            id="schedule-time"
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            required
          />

          <fieldset>
            <legend>What is it?</legend>
            <div className="schedule-choice-grid schedule-icon-choices">
              {icons.map((option) => (
                <label key={option.value}>
                  <input
                    type="radio"
                    name="schedule-icon"
                    value={option.value}
                    checked={icon === option.value}
                    onChange={() => setIcon(option.value)}
                  />
                  <span aria-hidden="true">{option.glyph}</span>
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Color</legend>
            <div className="schedule-color-choices">
              {colors.map((option) => (
                <label key={option.value} title={option.label}>
                  <input
                    type="radio"
                    name="schedule-color"
                    value={option.value}
                    checked={color === option.value}
                    onChange={() => setColor(option.value)}
                  />
                  <span
                    className={`schedule-color-swatch ${option.value}`}
                    aria-hidden="true"
                  />
                  <span className="sr-only">{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Recurrence</legend>
            <div className="recurrence-fields">
              <label className="sr-only" htmlFor="recurrence-interval">
                Recurrence number
              </label>
              <input
                id="recurrence-interval"
                type="number"
                min="1"
                max="365"
                value={recurrenceInterval}
                onChange={(event) => setRecurrenceInterval(event.target.value)}
                required
              />
              <label className="sr-only" htmlFor="recurrence-unit">
                Recurrence unit
              </label>
              <select
                id="recurrence-unit"
                value={recurrenceUnit}
                onChange={(event) =>
                  setRecurrenceUnit(
                    event.target.value as ScheduledMedicine["recurrenceUnit"],
                  )
                }
              >
                <option value="days">days</option>
                <option value="weeks">weeks</option>
              </select>
            </div>
          </fieldset>

          <label className="schedule-reminder-toggle">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(event) => {
                setSendEmail(event.target.checked);
              }}
            />
            Email dose reminders for scheduled medications
          </label>
          <p className="schedule-reminder-note">
            This uses the dose reminder setting in Email reminders and applies
            to scheduled medications on this account.
          </p>

          <div className="schedule-dialog-actions">
            <button type="button" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="primary-action" type="submit" disabled={busy}>
              {busy
                ? "Saving…"
                : scheduled
                  ? "Save changes"
                  : "Add to organizer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
