import {
  DragEvent as ReactDragEvent,
  FormEvent,
  useEffect,
  useState,
} from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Account } from "./auth";
import {
  MedicationDetail,
  MedicationSummary,
  InteractionResult,
  Page,
  SavedMedication,
  MedicationSchedule,
  currentMedicationSchedule,
  addRefillReminder,
  medicationDetail,
  removeMedication,
  saveMedication,
  savedMedications,
  checkInteractions,
  searchMedications,
  notificationSettings,
  refillReminders,
  removeRefillReminder,
  updateNotificationSettings,
  NotificationSettings,
  RefillReminder,
  ScheduleDoseInput,
  ScheduledMedicine,
  ScheduleInteractionWarning,
  createScheduleDose,
  removeScheduleDose,
  updateScheduleDose,
} from "./medications";
import { ScheduleDialog } from "./ScheduleDialog";

function message(error: unknown) {
  return error instanceof Error ? error.message : "Please try again.";
}

function doseGlyph(icon: ScheduledMedicine["icon"] | undefined) {
  if (icon === "injection") return "⌁";
  if (icon === "liquid") return "◒";
  return "◐";
}

type ScheduleDialogState = {
  medicine: SavedMedication | ScheduledMedicine;
  dayName: string;
  dayOfWeek: number;
};

function scheduleMedicineName(medicine: SavedMedication | ScheduledMedicine) {
  return "displayName" in medicine ? medicine.displayName : medicine.name;
}

function WeeklyOrganizer({
  savedMedicines,
  scheduleRefreshToken,
}: {
  savedMedicines: SavedMedication[];
  scheduleRefreshToken: number;
}) {
  const [selectedDay, setSelectedDay] = useState("Monday");
  const [schedule, setSchedule] = useState<MedicationSchedule | null>(null);
  const [interactionWarnings, setInteractionWarnings] = useState<
    ScheduleInteractionWarning[]
  >([]);
  const [openWarningKey, setOpenWarningKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<ScheduleDialogState | null>(null);
  const [removeId, setRemoveId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [takenIds, setTakenIds] = useState<Set<number>>(new Set());
  const [emailReminders, setEmailReminders] = useState(true);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const monday = new Date();
  const dayOfWeek = monday.getDay();
  monday.setDate(monday.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return {
      name: date.toLocaleDateString("en-US", { weekday: "long" }),
      number: date.getDate(),
      dayOfWeek: index,
    };
  });

  useEffect(() => {
    Promise.all([currentMedicationSchedule(), notificationSettings()]).then(
      ([nextResponse, nextSettings]) => {
        setSchedule(nextResponse.schedule);
        setInteractionWarnings(nextResponse.interactionWarnings);
        setEmailReminders(nextSettings.doseReminders);
      },
      (reason) => setError(message(reason)),
    );
  }, [scheduleRefreshToken]);

  const selectedMedicines = schedule?.[selectedDay] ?? [];

  function startDrop(
    event: ReactDragEvent<HTMLButtonElement>,
    dayName: string,
  ) {
    event.preventDefault();
    const raw = event.dataTransfer.getData("application/x-medcheck-medication");
    const plainName = event.dataTransfer.getData("text/plain");
    try {
      const medicine = raw
        ? (JSON.parse(raw) as SavedMedication)
        : savedMedicines.find((item) => item.displayName === plainName);
      const day = days.find((item) => item.name === dayName);
      if (day && medicine?.displayName) {
        setSelectedDay(dayName);
        setDialog({ medicine, dayName, dayOfWeek: day.dayOfWeek });
      }
    } catch {
      setError("That medication could not be added to the organizer.");
    }
  }

  async function saveDose(
    values: Omit<ScheduleDoseInput, "name"> & { emailReminders: boolean },
  ) {
    if (!dialog) return;
    setError("");
    if (values.emailReminders !== emailReminders) {
      await updateNotificationSettings({
        doseReminders: values.emailReminders,
      });
      setEmailReminders(values.emailReminders);
    }
    const scheduled = "id" in dialog.medicine ? dialog.medicine : null;
    const doseValues = {
      name: scheduleMedicineName(dialog.medicine),
      dayOfWeek: values.dayOfWeek,
      time: values.time,
      icon: values.icon,
      color: values.color,
      recurrenceInterval: values.recurrenceInterval,
      recurrenceUnit: values.recurrenceUnit,
    };
    if (scheduled) await updateScheduleDose(scheduled.id, doseValues);
    else await createScheduleDose(doseValues);
    const nextResponse = await currentMedicationSchedule();
    setSchedule(nextResponse.schedule);
    setInteractionWarnings(nextResponse.interactionWarnings);
    setDialog(null);
  }

  async function removeDose(dose: ScheduledMedicine) {
    setBusyId(dose.id);
    setError("");
    try {
      await removeScheduleDose(dose.id);
      setSchedule((current) =>
        current
          ? Object.fromEntries(
              Object.entries(current).map(([name, doses]) => [
                name,
                doses.filter((item) => item.id !== dose.id),
              ]),
            )
          : current,
      );
      setRemoveId(null);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="weekly-organizer" aria-labelledby="organizer-title">
      <div className="organizer-heading">
        <div>
          <p className="section-label">Plan ahead</p>
          <h2 id="organizer-title">Weekly organizer</h2>
        </div>
        <span className="organizer-caption">Tap a day to open</span>
      </div>
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      <div className="organizer" role="group" aria-label="Medication week">
        {days.map((day) => {
          const doses = schedule?.[day.name] ?? [];
          return (
            <button
              className={`organizer-day ${
                dragOverDay === day.name ? "drag-over" : ""
              }`}
              type="button"
              key={day.name}
              aria-label={`${day.name} ${day.number}`}
              aria-pressed={selectedDay === day.name}
              onClick={() => setSelectedDay(day.name)}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragOverDay(day.name);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
                setDragOverDay(day.name);
              }}
              onDragLeave={() => setDragOverDay(null)}
              onDrop={(event) => {
                setDragOverDay(null);
                startDrop(event, day.name);
              }}
            >
              <span className="organizer-day-name">{day.name.slice(0, 3)}</span>
              <span className="organizer-day-number">{day.number}</span>
              <span className="pill-compartment" aria-hidden="true">
                {doses.length > 0 ? (
                  doses
                    .slice(0, 3)
                    .map((dose) => <span className="pill" key={dose.id} />)
                ) : (
                  <>
                    <span className="pill-empty" />
                    <span className="drop-hint" aria-hidden="true">
                      Drop here
                    </span>
                  </>
                )}
              </span>
              <span className="sr-only">
                {doses.length} medication{" "}
                {doses.length === 1 ? "dose" : "doses"}
              </span>
            </button>
          );
        })}
      </div>
      <div className="organizer-details" aria-live="polite">
        <div className="organizer-details-heading">
          <p className="section-label">Open compartment</p>
          <h3>{selectedDay}&apos;s medicines</h3>
        </div>
        {selectedMedicines.length > 0 ? (
          <ul className="dose-list">
            {selectedMedicines.map((medicine) => {
              const warning = interactionWarnings.find(
                (item) =>
                  item.occurrenceKey ===
                  `${medicine.id}:${days.findIndex((day) => day.name === selectedDay)}`,
              );
              const warningId = `interaction-warning-${medicine.id}-${selectedDay}`;
              const warningOpen = warning?.occurrenceKey === openWarningKey;
              return (
                <li
                  className={`dose-card dose-color-${medicine.color ?? "green"} ${
                    takenIds.has(medicine.id) ? "dose-taken" : ""
                  }`}
                  key={medicine.id}
                >
                  <button
                    className="dose-main"
                    type="button"
                    onClick={() =>
                      setDialog({
                        medicine,
                        dayName: selectedDay,
                        dayOfWeek:
                          days.find((day) => day.name === selectedDay)
                            ?.dayOfWeek ?? 0,
                      })
                    }
                  >
                    <span
                      className={`dose-icon ${medicine.icon ?? "pill"}`}
                      aria-hidden="true"
                    >
                      {doseGlyph(medicine.icon)}
                    </span>
                    <span className="dose-copy">
                      <strong>{medicine.name}</strong>
                      <span>{medicine.time}</span>
                      <small>
                        Every {medicine.recurrenceInterval ?? 1}{" "}
                        {medicine.recurrenceUnit ?? "weeks"}
                      </small>
                    </span>
                  </button>
                  <span className={`food-badge ${medicine.food}`}>
                    {medicine.food === "with food"
                      ? "Take with food"
                      : "Take without food"}
                  </span>
                  <div className="dose-actions">
                    <button
                      type="button"
                      aria-label={`Edit ${medicine.name} schedule`}
                      onClick={() =>
                        setDialog({
                          medicine,
                          dayName: selectedDay,
                          dayOfWeek:
                            days.find((day) => day.name === selectedDay)
                              ?.dayOfWeek ?? 0,
                        })
                      }
                    >
                      Info
                    </button>
                    <button
                      type="button"
                      className={
                        takenIds.has(medicine.id) ? "taken-action" : ""
                      }
                      aria-label={
                        takenIds.has(medicine.id)
                          ? `Mark ${medicine.name} as not taken`
                          : `Mark ${medicine.name} as taken`
                      }
                      aria-pressed={takenIds.has(medicine.id)}
                      onClick={() =>
                        setTakenIds((current) => {
                          const next = new Set(current);
                          if (next.has(medicine.id)) next.delete(medicine.id);
                          else next.add(medicine.id);
                          return next;
                        })
                      }
                    >
                      ✓
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${medicine.name} from schedule`}
                      onClick={() => setRemoveId(medicine.id)}
                    >
                      …
                    </button>
                  </div>
                  {removeId === medicine.id && (
                    <div
                      className="dose-remove-popover"
                      role="dialog"
                      aria-label="Remove scheduled medication"
                    >
                      <span>Remove {medicine.name} from this organizer?</span>
                      <button
                        type="button"
                        disabled={busyId === medicine.id}
                        onClick={() => removeDose(medicine)}
                      >
                        {busyId === medicine.id ? "Removing…" : "Remove"}
                      </button>
                      <button type="button" onClick={() => setRemoveId(null)}>
                        Cancel
                      </button>
                    </div>
                  )}
                  {warning && (
                    <button
                      className="interaction-warning"
                      type="button"
                      title={`Potential interaction with ${warning.otherMedicationName} at ${warning.otherTime}.`}
                      aria-label={`Potential interaction between ${medicine.name} and ${warning.otherMedicationName}. Show details.`}
                      aria-expanded={warningOpen}
                      aria-controls={warningId}
                      onClick={() =>
                        setOpenWarningKey(
                          warningOpen ? null : warning.occurrenceKey,
                        )
                      }
                    >
                      <span aria-hidden="true">!</span>
                    </button>
                  )}
                  {warning && warningOpen && (
                    <p className="interaction-warning-details" id={warningId}>
                      Potential interaction with {warning.otherMedicationName}{" "}
                      at {warning.otherTime}.{" "}
                      {warning.findings[0]?.text ??
                        "Review the medication label."}{" "}
                      {warning.findings[0]?.sourceUrl && (
                        <>
                          <a
                            href={warning.findings[0].sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            View source label
                          </a>{" "}
                        </>
                      )}
                      {warning.disclaimer}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="organizer-empty">
            No medicines scheduled for this day.
          </p>
        )}
      </div>
      {dialog && (
        <ScheduleDialog
          medicine={dialog.medicine}
          dayName={dialog.dayName}
          dayOfWeek={dialog.dayOfWeek}
          emailReminders={emailReminders}
          onClose={() => setDialog(null)}
          onSave={saveDose}
        />
      )}
    </section>
  );
}

function NotificationPanel() {
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [refills, setRefills] = useState<RefillReminder[]>([]);
  const [name, setName] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    Promise.all([notificationSettings(), refillReminders()]).then(
      ([nextSettings, nextRefills]) => {
        setSettings(nextSettings);
        setRefills(nextRefills.data);
      },
      (reason) => setError(message(reason)),
    );
  }, []);

  async function toggle(key: keyof NotificationSettings, value: boolean) {
    try {
      setSettings((current) => current && { ...current, [key]: value });
      setSaved(false);
      const next = await updateNotificationSettings({ [key]: value });
      setSettings(next);
      setSaved(true);
    } catch (reason) {
      setError(message(reason));
    }
  }

  async function addRefill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const refill = await addRefillReminder(name.trim(), dueDate);
      setRefills((current) =>
        [...current, refill].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      );
      setName("");
      setDueDate("");
      setError("");
    } catch (reason) {
      setError(message(reason));
    }
  }

  async function removeRefill(id: number) {
    try {
      await removeRefillReminder(id);
      setRefills((current) => current.filter((refill) => refill.id !== id));
    } catch (reason) {
      setError(message(reason));
    }
  }

  return (
    <section
      className="notification-panel"
      aria-labelledby="notification-title"
    >
      <p className="section-label">Stay on track</p>
      <h2 id="notification-title">Email reminders</h2>
      <p className="page-note">
        Dose and vitamin reminders arrive one hour before the scheduled time.
        Refill reminders arrive seven days before the date you enter.
      </p>
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      {settings && (
        <div className="notification-options">
          {(
            [
              ["doseReminders", "Medication dose reminders"],
              ["vitaminReminders", "Vitamin reminders"],
              ["refillReminders", "Prescription refill reminders"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={(event) => toggle(key, event.target.checked)}
              />
              {label}
            </label>
          ))}
        </div>
      )}
      {saved && <p role="status">Reminder settings saved.</p>}
      <form className="refill-form" onSubmit={addRefill}>
        <label htmlFor="refill-name">Medication</label>
        <input
          id="refill-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={200}
          required
        />
        <label htmlFor="refill-date">Refill due date</label>
        <input
          id="refill-date"
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
          required
        />
        <button type="submit">Add refill reminder</button>
      </form>
      {refills.length > 0 && (
        <ul className="refill-list">
          {refills.map((refill) => (
            <li key={refill.id}>
              <span>
                <strong>{refill.name}</strong> · due {refill.dueDate}
              </span>
              <button type="button" onClick={() => removeRefill(refill.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="medical-notice">
        Reminders are informational only. Follow your clinician&apos;s
        instructions and confirm refills with your pharmacy.
      </p>
    </section>
  );
}

function MedicineLink({
  medicine,
  draggable,
  onDragStart,
}: {
  medicine: MedicationSummary;
  draggable?: boolean;
  onDragStart?: (event: ReactDragEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link
      to={`/medications/${medicine.provider}/${medicine.externalId}`}
      draggable={draggable}
      onDragStart={onDragStart}
    >
      <span className={draggable ? "drag-title" : undefined}>
        {medicine.displayName}
      </span>
    </Link>
  );
}

function Metadata({ medicine }: { medicine: MedicationSummary }) {
  return (
    <p className="medicine-meta">
      {medicine.genericName && <>Generic: {medicine.genericName} · </>}
      {medicine.dosageForms.length > 0 && (
        <>{medicine.dosageForms.join(", ")} · </>
      )}
      {medicine.routes.length > 0 && <>{medicine.routes.join(", ")} · </>}
      Product label
    </p>
  );
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [input, setInput] = useState(query);
  const [results, setResults] = useState<Page<MedicationSummary> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => setInput(query), [query]);
  useEffect(() => {
    if (!query) return;
    let active = true;
    setLoading(true);
    setError("");
    setResults(null);
    searchMedications(query, page)
      .then(
        (data) => {
          if (active) setResults(data);
        },
        (reason) => {
          if (active) setError(message(reason));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, page]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = input.trim();
    if (value) setParams({ q: value });
  }

  return (
    <section className="content-page" aria-labelledby="search-title">
      <p className="section-label">Explore labels</p>
      <h1 id="search-title">Medication search</h1>
      <form className="search-form" role="search" onSubmit={submit}>
        <label className="sr-only" htmlFor="medication-search">
          Medication name
        </label>
        <input
          id="medication-search"
          type="search"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Search a brand or generic name"
          maxLength={100}
          required
        />
        <button type="submit">Search</button>
      </form>
      <p className="page-note">
        Searches FDA product labels by brand or generic name. Similar names may
        represent different products or manufacturers.
      </p>
      {loading && <p role="status">Searching labels…</p>}
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      {results && (
        <>
          <p role="status">
            {results.data.length
              ? `Results for “${query}”`
              : `No labels found for “${query}”. Try another name.`}
          </p>
          <ul className="medicine-list">
            {results.data.map((medicine) => (
              <li key={medicine.externalId}>
                <MedicineLink medicine={medicine} />
                <Metadata medicine={medicine} />
                {medicine.isSaved && <span className="saved-badge">Saved</span>}
              </li>
            ))}
          </ul>
          <div className="pagination">
            {page > 1 && (
              <button
                type="button"
                onClick={() => setParams({ q: query, page: String(page - 1) })}
              >
                Previous
              </button>
            )}
            {results.pagination.hasNextPage && (
              <button
                type="button"
                onClick={() => setParams({ q: query, page: String(page + 1) })}
              >
                Next
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function DetailPage({
  account,
  onSignIn,
}: {
  account: Account | null;
  onSignIn: () => void;
}) {
  const { provider = "", externalId = "" } = useParams();
  const [medicine, setMedicine] = useState<MedicationDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setMedicine(null);
    setError("");
    medicationDetail(provider, externalId).then(
      (data) => {
        if (active) setMedicine(data);
      },
      (reason) => {
        if (active) setError(message(reason));
      },
    );
    return () => {
      active = false;
    };
  }, [provider, externalId, account]);

  async function save() {
    if (!medicine) return;
    if (!account) {
      onSignIn();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveMedication(medicine);
      setMedicine({ ...medicine, isSaved: true });
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="content-page detail-page">
      <Link className="home-link" to="/">
        ← Search another medication
      </Link>
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      {!medicine && !error && <p role="status">Loading label…</p>}
      {medicine && (
        <>
          <p className="section-label">FDA product label</p>
          <h1>{medicine.displayName}</h1>
          <Metadata medicine={medicine} />
          <div className="detail-actions">
            {medicine.isSaved ? (
              <span className="saved-badge">Saved to My Medication</span>
            ) : (
              <button type="button" disabled={busy} onClick={save}>
                {busy
                  ? "Saving…"
                  : account
                    ? "Save to My Medication"
                    : "Sign in to save"}
              </button>
            )}
            {medicine.isSaved && (
              <Link to="/my-medication">View My Medication</Link>
            )}
            <Link
              to={`/interactions?firstProvider=${encodeURIComponent(
                medicine.provider,
              )}&firstId=${encodeURIComponent(medicine.externalId)}`}
            >
              Check against another medication
            </Link>
          </div>
          <p className="medical-notice">{medicine.disclaimer}</p>
          {medicine.isStale && (
            <p className="page-note">
              This is a saved copy. The latest label could not be retrieved;
              check the source for current information.
            </p>
          )}
          <dl className="label-metadata">
            <div>
              <dt>Label effective date</dt>
              <dd>{medicine.labelEffectiveDate ?? "Not provided"}</dd>
            </div>
            <div>
              <dt>Dataset updated</dt>
              <dd>{medicine.datasetUpdatedAt ?? "Not provided"}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>
                <a
                  href={medicine.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View on openFDA ↗
                </a>
              </dd>
            </div>
          </dl>
          {medicine.sections.length ? (
            medicine.sections.map((section) => (
              <section className="label-section" key={section.key}>
                <h2>{section.title}</h2>
                <p>{section.text}</p>
              </section>
            ))
          ) : (
            <p>No label sections are available for this product.</p>
          )}
        </>
      )}
    </article>
  );
}

export function InteractionPage() {
  const [params] = useSearchParams();
  const firstProvider = params.get("firstProvider") ?? "";
  const firstId = params.get("firstId") ?? "";
  const [first, setFirst] = useState<MedicationDetail | null>(null);
  const [secondQuery, setSecondQuery] = useState("");
  const [matches, setMatches] = useState<Page<MedicationSummary> | null>(null);
  const [second, setSecond] = useState<MedicationSummary | null>(null);
  const [result, setResult] = useState<InteractionResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!firstProvider || !firstId) return;
    medicationDetail(firstProvider, firstId).then(setFirst, (reason) =>
      setError(message(reason)),
    );
  }, [firstProvider, firstId]);

  async function findSecond(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = secondQuery.trim();
    if (!query) return;
    setBusy(true);
    setError("");
    setMatches(null);
    setSecond(null);
    setResult(null);
    try {
      setMatches(await searchMedications(query, 1));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function runCheck() {
    if (!first || !second) return;
    setBusy(true);
    setError("");
    try {
      setResult(await checkInteractions(first, second));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="content-page" aria-labelledby="interaction-title">
      <p className="section-label">Label screening</p>
      <h1 id="interaction-title">Check two medications</h1>
      <p className="page-note">
        Select exact product labels. We check whether either label names the
        other product or ingredient in its drug-interactions section.
      </p>
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      {!first && !error && <p role="status">Loading first medication…</p>}
      {first && (
        <div className="interaction-card">
          <h2>First medication</h2>
          <p>
            <strong>{first.displayName}</strong>
            {first.genericName && <> · {first.genericName}</>}
          </p>
        </div>
      )}
      <form className="search-form interaction-search" onSubmit={findSecond}>
        <label className="sr-only" htmlFor="second-medication">
          Search for the second medication
        </label>
        <input
          id="second-medication"
          type="search"
          value={secondQuery}
          onChange={(event) => setSecondQuery(event.target.value)}
          placeholder="Search the second brand or generic name"
          maxLength={100}
          required
        />
        <button type="submit" disabled={busy}>
          Find
        </button>
      </form>
      {matches && (
        <ul className="medicine-list" aria-label="Second medication choices">
          {matches.data.map((medicine) => (
            <li key={medicine.externalId}>
              <MedicineLink medicine={medicine} />
              <Metadata medicine={medicine} />
              <button
                type="button"
                disabled={medicine.externalId === first?.externalId}
                onClick={() => {
                  setSecond(medicine);
                  setResult(null);
                  setError("");
                }}
              >
                {medicine.externalId === first?.externalId
                  ? "Already selected"
                  : second?.externalId === medicine.externalId
                    ? "Selected"
                    : "Select"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {second && (
        <div className="interaction-card">
          <h2>Second medication</h2>
          <p>
            <strong>{second.displayName}</strong>
            {second.genericName && <> · {second.genericName}</>}
          </p>
          <button type="button" disabled={busy} onClick={runCheck}>
            {busy ? "Checking…" : "Check labels"}
          </button>
        </div>
      )}
      {result && <InteractionResults result={result} />}
    </section>
  );
}

function InteractionResults({ result }: { result: InteractionResult }) {
  return (
    <section className="interaction-result" aria-live="polite">
      <h2>
        {result.status === "label_match"
          ? "Interaction information found"
          : "No matching interaction text found"}
      </h2>
      {result.status === "label_match" ? (
        result.findings.map((finding) => (
          <article
            className="interaction-finding"
            key={finding.sourceMedication}
          >
            <h3>{finding.sourceMedication} label</h3>
            <p>{finding.text}</p>
            <p className="page-note">
              Matched: {finding.matchedTerm}. Label effective:{" "}
              {finding.labelEffectiveDate ?? "not provided"}. Dataset updated:{" "}
              {finding.datasetUpdatedAt ?? "not provided"}.{" "}
              <a
                href={finding.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                View source ↗
              </a>
            </p>
          </article>
        ))
      ) : (
        <p>
          Neither retrieved label named the other selected product or ingredient
          in its interaction section.
        </p>
      )}
      <p className="medical-notice">{result.disclaimer}</p>
    </section>
  );
}

function AutomaticInteractions({
  medicines,
}: {
  medicines: SavedMedication[];
}) {
  const [checks, setChecks] = useState<
    { key: string; names: string; result?: InteractionResult; error?: string }[]
  >([]);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let active = true;
    setChecks([]);
    setChecking(medicines.length > 1);
    async function screen() {
      await Promise.resolve();
      for (let first = 0; first < medicines.length; first++) {
        for (let second = first + 1; second < medicines.length; second++) {
          if (!active) return;
          const key = `${medicines[first].savedId}:${medicines[second].savedId}`;
          const names = `${medicines[first].displayName} + ${medicines[second].displayName}`;
          try {
            const result = await checkInteractions(
              medicines[first],
              medicines[second],
            );
            if (active)
              setChecks((current) => [...current, { key, names, result }]);
          } catch (reason) {
            if (active)
              setChecks((current) => [
                ...current,
                { key, names, error: message(reason) },
              ]);
          }
        }
      }
      if (active) setChecking(false);
    }
    void screen();
    return () => {
      active = false;
    };
  }, [medicines]);

  return (
    <section
      className="interaction-card"
      aria-labelledby="saved-interactions-title"
    >
      <h2 id="saved-interactions-title">Interaction screening</h2>
      <p>
        Your saved medications are checked automatically against each other
        using current product labels. No match does not mean they are safe to
        combine.
      </p>
      {medicines.length < 2 && (
        <p>Save at least two medications to check their labels together.</p>
      )}
      {checking && (
        <p role="status">
          Checking saved medication pairs… {checks.length} of{" "}
          {(medicines.length * (medicines.length - 1)) / 2} checked.
        </p>
      )}
      {checks.map((check) => (
        <article key={check.key}>
          <h3>{check.names}</h3>
          {check.error && (
            <p className="page-error" role="alert">
              Could not check this pair: {check.error}
            </p>
          )}
          {check.result && <InteractionResults result={check.result} />}
        </article>
      ))}
      {!checking && medicines.length > 1 && (
        <p role="status">
          Screening finished. {checks.filter((check) => check.result).length} of{" "}
          {checks.length} pairs checked successfully.
        </p>
      )}
    </section>
  );
}

export function SavedPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Page<SavedMedication> | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [scheduleRefreshToken, setScheduleRefreshToken] = useState(0);
  useEffect(() => {
    let active = true;
    setResults(null);
    setError("");
    async function loadLibrary() {
      const first = await savedMedications(1);
      const data = [...first.data];
      let current = first;
      while (active && current.pagination.hasNextPage) {
        current = await savedMedications(current.pagination.page + 1);
        data.push(...current.data);
      }
      if (active) setResults({ ...first, data });
    }
    loadLibrary().catch((reason) => {
      if (active) setError(message(reason));
    });
    return () => {
      active = false;
    };
  }, []);

  async function remove(item: SavedMedication) {
    setBusyId(item.savedId);
    setError("");
    try {
      await removeMedication(item.savedId);
      setConfirmId(null);
      setScheduleRefreshToken((current) => current + 1);
      setResults(
        (current) =>
          current && {
            ...current,
            data: current.data.filter((x) => x.savedId !== item.savedId),
          },
      );
      if (
        results &&
        (page - 1) * results.pagination.pageSize >= results.data.length - 1 &&
        page > 1
      )
        setPage(page - 1);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      className="content-page saved-medicines"
      aria-labelledby="saved-page-title"
    >
      <p className="section-label">Your library</p>
      <h1 id="saved-page-title">My Medication</h1>
      <p className="page-note">
        Labels you save are collected here for later review. Drag a medication
        onto a day in the organizer to schedule it.
      </p>
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      {!results && !error && <p role="status">Loading saved medications…</p>}
      {results &&
        (results.data.length ? (
          <>
            <AutomaticInteractions medicines={results.data} />
            <ul className="medicine-list">
              {results.data
                .slice(
                  (page - 1) * results.pagination.pageSize,
                  page * results.pagination.pageSize,
                )
                .map((medicine) => (
                  <li key={medicine.savedId} className="saved-medicine-item">
                    <MedicineLink
                      medicine={medicine}
                      draggable
                      onDragStart={(event) => {
                        const payload = JSON.stringify(medicine);
                        event.dataTransfer.setData(
                          "application/x-medcheck-medication",
                          payload,
                        );
                        event.dataTransfer.setData(
                          "text/plain",
                          medicine.displayName,
                        );
                        event.dataTransfer.effectAllowed = "copy";
                      }}
                    />
                    <Metadata medicine={medicine} />
                    {medicine.isStale && (
                      <p className="page-note">
                        Saved label may be out of date. Open it to check for an
                        update.
                      </p>
                    )}
                    {confirmId === medicine.savedId ? (
                      <div className="remove-confirmation">
                        <span>
                          Remove this label? Its organizer entries will also be
                          removed.
                        </span>
                        <button
                          type="button"
                          disabled={busyId === medicine.savedId}
                          onClick={() => remove(medicine)}
                        >
                          {busyId === medicine.savedId
                            ? "Removing…"
                            : "Confirm remove"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === medicine.savedId}
                          onClick={() => setConfirmId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmId(medicine.savedId)}
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
            </ul>
            <div className="pagination">
              {page > 1 && (
                <button type="button" onClick={() => setPage(page - 1)}>
                  Previous
                </button>
              )}
              {page * results.pagination.pageSize < results.data.length && (
                <button type="button" onClick={() => setPage(page + 1)}>
                  Next
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="empty-state">
            <span className="empty-state-icon" aria-hidden="true">
              +
            </span>
            <h2>No saved medicines yet.</h2>
            <p>Search product labels and save ones you want to review.</p>
            <button
              type="button"
              className="home-link"
              onClick={() => navigate("/")}
            >
              Search medications
            </button>
          </div>
        ))}
      <WeeklyOrganizer
        savedMedicines={results?.data ?? []}
        scheduleRefreshToken={scheduleRefreshToken}
      />
      <NotificationPanel />
    </section>
  );
}
