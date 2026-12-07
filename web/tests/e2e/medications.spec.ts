import { expect, test } from "./fixtures";

const id = "00653b7c-7099-487e-9a01-e89781c21323";
const medicine = {
  provider: "openfda",
  externalId: id,
  displayName: "Ibuprofen Dye Free",
  genericName: "IBUPROFEN",
  brandNames: ["Ibuprofen Dye Free"],
  activeIngredients: ["Ibuprofen 200 mg"],
  dosageForms: [],
  routes: ["ORAL"],
  rxcui: null,
};
const pagination = { page: 1, pageSize: 20, hasNextPage: false };

test("search, inspect, sign in, save, review, and remove a label", async ({
  page,
}) => {
  let signedIn = false;
  let saved = false;
  const user = {
    id: 1,
    email: "member@example.com",
    username: "member@example.com",
  };
  await page.route("**/api/auth/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("csrf/"))
      return route.fulfill({ json: { csrfToken: "token" } });
    if (path.endsWith("me/"))
      return route.fulfill({
        status: signedIn ? 200 : 401,
        json: signedIn ? { user } : {},
      });
    if (path.endsWith("logout/")) {
      signedIn = false;
      return route.fulfill({ json: { ok: true } });
    }
    signedIn = true;
    return route.fulfill({ json: { user } });
  });
  await page.route("**/api/medications/?**", (route) =>
    route.fulfill({
      json: {
        data: [{ ...medicine, isSaved: saved }],
        pagination,
      },
    }),
  );
  await page.route(`**/api/medications/openfda/${id}/`, (route) =>
    route.fulfill({
      json: {
        ...medicine,
        isSaved: saved,
        sections: [
          {
            key: "warnings",
            title: "Warnings",
            text: "Ask a doctor. <script>not markup</script>",
          },
        ],
        labelEffectiveDate: "2026-04-29",
        datasetUpdatedAt: "2026-10-16",
        fetchedAt: "2026-10-19T00:00:00Z",
        isStale: false,
        sourceUrl: `https://api.fda.gov/drug/label.json?search=set_id%3A%22${id}%22`,
        disclaimer:
          "This is product-label information, not personal medical advice.",
      },
    }),
  );
  await page.route("**/api/saved-medications/**", (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    if (method === "POST") {
      expect(route.request().headers()["x-csrftoken"]).toBe("token");
      saved = true;
      return route.fulfill({
        status: 201,
        json: { savedId: 1, created: true },
      });
    }
    if (method === "DELETE") {
      expect(route.request().headers()["x-csrftoken"]).toBe("token");
      saved = false;
      return route.fulfill({ status: 204, body: "" });
    }
    expect(path).toBe("/api/saved-medications/");
    return route.fulfill({
      json: {
        data: saved
          ? [
              {
                ...medicine,
                savedId: 1,
                savedAt: "2026-10-19T00:00:00Z",
                labelEffectiveDate: "2026-04-29",
                isStale: false,
              },
            ]
          : [],
        pagination,
      },
    });
  });

  await page.goto("/");
  await page.getByRole("searchbox").fill("ibuprofen");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: "Ibuprofen Dye Free" }).click();
  await expect(page.getByRole("heading", { name: "Warnings" })).toBeVisible();
  await expect(
    page.getByText("Ask a doctor. <script>not markup</script>"),
  ).toBeVisible();
  await expect(page.locator(".label-section script")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in to save" }).click();
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill("strong-password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Save to My Medication" }).click();
  await expect(page.getByText("Saved to My Medication")).toBeVisible();
  await page.getByRole("link", { name: "View My Medication" }).click();
  await expect(
    page.getByRole("link", { name: "Ibuprofen Dye Free" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Ibuprofen Dye Free" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Confirm remove" }).click();
  await expect(
    page.getByRole("heading", { name: "No saved medicines yet." }),
  ).toBeVisible();
});

test("dragging a saved medication opens the schedule editor and supports dose actions", async ({
  page,
}) => {
  const savedMedicine = {
    ...medicine,
    savedId: 1,
    savedAt: "2026-10-19T00:00:00Z",
    labelEffectiveDate: null,
    isStale: false,
  };
  const user = { id: 1, email: "member@example.com" };
  let doseId = 42;
  let removed = false;
  const dayNames = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];
  let mockedSchedule = Object.fromEntries(dayNames.map((day) => [day, []]));

  function setMockedSchedule(values: Record<string, unknown>, time: string) {
    const dayOfWeek = values.dayOfWeek as number;
    const interval = values.recurrenceInterval as number;
    const unit = values.recurrenceUnit as string;
    const dose = {
      id: doseId,
      name: values.name as string,
      time,
      timeValue: values.time as string,
      food: "without food",
      icon: values.icon,
      color: values.color,
      recurrenceInterval: interval,
      recurrenceUnit: unit,
    };
    mockedSchedule = Object.fromEntries(
      dayNames.map((day, index) => [
        day,
        unit === "days" && (index - dayOfWeek) % interval === 0
          ? [dose]
          : index === dayOfWeek
            ? [dose]
            : [],
      ]),
    );
  }

  await page.route("**/api/auth/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/csrf/")
        ? { csrfToken: "token" }
        : { user },
    }),
  );
  await page.route("**/api/saved-medications/**", (route) =>
    route.fulfill({
      json: { data: removed ? [] : [savedMedicine], pagination },
    }),
  );
  await page.route("**/api/medications/schedule/", (route) =>
    route.fulfill({ json: { schedule: mockedSchedule } }),
  );
  await page.route("**/api/medications/schedule/doses/", async (route) => {
    expect(route.request().method()).toBe("POST");
    const values = route.request().postDataJSON();
    setMockedSchedule(values, "9:30 AM");
    return route.fulfill({
      status: 201,
      json: {
        dose: {
          id: doseId,
          name: values.name,
          time: "9:30 AM",
          timeValue: values.time,
          food: "without food",
          icon: values.icon,
          color: values.color,
          recurrenceInterval: values.recurrenceInterval,
          recurrenceUnit: values.recurrenceUnit,
        },
      },
    });
  });
  await page.route("**/api/medications/schedule/doses/*/", async (route) => {
    if (route.request().method() === "DELETE") {
      removed = true;
      return route.fulfill({ status: 204 });
    }
    const values = route.request().postDataJSON();
    setMockedSchedule(values, "10:00 AM");
    return route.fulfill({
      json: {
        dose: {
          id: doseId,
          name: medicine.displayName,
          time: "10:00 AM",
          timeValue: values.time,
          food: "without food",
          icon: values.icon,
          color: values.color,
          recurrenceInterval: values.recurrenceInterval,
          recurrenceUnit: values.recurrenceUnit,
        },
      },
    });
  });

  await page.goto("/my-medication");
  const savedRow = page.locator(".saved-medicine-item");
  await expect(savedRow).toBeVisible();
  await page.evaluate(() => {
    const source = document.querySelector<HTMLAnchorElement>(
      ".saved-medicine-item a",
    );
    const target = document.querySelector<HTMLButtonElement>(".organizer-day");
    if (!source || !target) throw new Error("Drag source or target not found");
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, dataTransfer }),
    );
    target.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, dataTransfer }),
    );
    target.dispatchEvent(
      new DragEvent("drop", { bubbles: true, dataTransfer }),
    );
    source.dispatchEvent(
      new DragEvent("dragend", { bubbles: true, dataTransfer }),
    );
  });
  await expect(
    page.getByRole("heading", { name: "Schedule Ibuprofen Dye Free" }),
  ).toBeVisible();
  await page.getByLabel("Time to take").fill("09:30");
  await page.locator('input[name="schedule-icon"][value="liquid"]').check();
  await expect(
    page.locator('input[name="schedule-color"][value="pink"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('input[name="schedule-color"][value="rainbow"]'),
  ).toHaveCount(1);
  await page.locator('input[name="schedule-color"][value="rainbow"]').check();
  await page.getByLabel("Recurrence number").fill("2");
  await page.getByLabel("Recurrence unit").selectOption("days");
  await page.getByRole("button", { name: "Add to organizer" }).click();
  await expect(page.getByText("Every 2 days")).toBeVisible();
  await page.getByRole("button", { name: /Wednesday/ }).click();
  await expect(
    page.getByRole("button", { name: /Ibuprofen Dye Free 9:30 AM/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Monday/ }).click();

  await page.locator(".dose-main").click();
  await expect(
    page.getByRole("heading", { name: "Edit scheduled medication" }),
  ).toBeVisible();
  await page.getByLabel("Time to take").fill("10:00");
  await page.getByLabel("Recurrence number").fill("1");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("10:00 AM")).toBeVisible();
  await page.getByRole("button", { name: /Tuesday/ }).click();
  await expect(
    page.getByRole("button", { name: /Ibuprofen Dye Free 10:00 AM/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Monday/ }).click();

  const takenButton = page.getByRole("button", {
    name: "Mark Ibuprofen Dye Free as taken",
  });
  await takenButton.click();
  await expect(
    page.getByRole("button", {
      name: "Mark Ibuprofen Dye Free as not taken",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Remove Ibuprofen Dye Free from schedule" })
    .click();
  const removeDialog = page.getByRole("dialog", {
    name: "Remove scheduled medication",
  });
  await expect(removeDialog).toBeVisible();
  await removeDialog
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await expect(
    page.getByText("No medicines scheduled for this day."),
  ).toBeVisible();
});

test("shows provider errors without losing the search form", async ({
  page,
}) => {
  await page.route("**/api/medications/?**", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: {
          code: "PROVIDER_UNAVAILABLE",
          message: "Drug information is temporarily unavailable.",
        },
      },
    }),
  );
  await page.goto("/search?q=ibuprofen");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Drug information is temporarily unavailable." }),
  ).toHaveText("Drug information is temporarily unavailable.");
  await expect(
    page.getByRole("searchbox", { name: "Medication name" }),
  ).toBeVisible();
});

test("automatically checks the full library, keeps partial results, and rechecks after removal", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const medicines = [
    medicine,
    { ...medicine, externalId: "second-label", displayName: "Aspirin" },
    { ...medicine, externalId: "third-label", displayName: "Third medicine" },
  ].map((item, i) => ({
    ...item,
    savedId: i + 1,
    savedAt: "2026-10-19",
    labelEffectiveDate: null,
    isStale: false,
  }));
  let removed = false;
  await page.route("**/api/auth/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("csrf/")
        ? { csrfToken: "token" }
        : { user: { id: 1, email: "member@example.com" } },
    }),
  );
  await page.route("**/api/saved-medications/**", (route) => {
    if (route.request().method() === "DELETE") {
      removed = true;
      return route.fulfill({ status: 204 });
    }
    const pageNumber = Number(
      new URL(route.request().url()).searchParams.get("page"),
    );
    return route.fulfill({
      json: {
        data:
          pageNumber === 1
            ? medicines
                .slice(0, 2)
                .filter((item) => !removed || item.savedId !== 1)
            : medicines.slice(2),
        pagination: {
          page: pageNumber,
          pageSize: 2,
          hasNextPage: pageNumber === 1,
        },
      },
    });
  });
  const pairs: string[][] = [];
  await page.route("**/api/medications/interactions/check/", async (route) => {
    const ids = route
      .request()
      .postDataJSON()
      .medications.map((item: { externalId: string }) => item.externalId);
    pairs.push(ids);
    if (ids.includes("third-label") && ids.includes(medicine.externalId))
      return route.fulfill({
        status: 503,
        json: { error: { message: "Provider unavailable." } },
      });
    const matched = ids.includes(medicine.externalId);
    return route.fulfill({
      json: {
        status: matched ? "label_match" : "no_label_match",
        medications: [],
        findings: matched
          ? [
              {
                sourceMedication: medicine.displayName,
                targetMedication: "Aspirin",
                matchedTerm: "aspirin",
                text: "Consult a pharmacist about aspirin.",
                sourceUrl: "https://api.fda.gov/drug/label.json",
                labelEffectiveDate: null,
                datasetUpdatedAt: null,
              },
            ]
          : [],
        disclaimer: "No match does not prove safety.",
      },
    });
  });
  await page.goto("/my-medication");
  await expect(
    page.getByText("Screening finished. 2 of 3 pairs checked successfully."),
  ).toBeVisible();
  expect(pairs).toHaveLength(3);
  await expect(
    page
      .getByRole("region", { name: "Interaction screening" })
      .getByRole("checkbox"),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check labels" })).toHaveCount(
    0,
  );
  await expect(
    page.getByText("Consult a pharmacist about aspirin."),
  ).toBeVisible();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Could not check this pair: Provider unavailable." }),
  ).toHaveText("Could not check this pair: Provider unavailable.");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Third medicine" }),
  ).toBeVisible();
  expect(pairs).toHaveLength(3);
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await page
    .getByRole("button", { name: "Remove", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Confirm remove" }).click();
  await expect(
    page.getByText("Screening finished. 1 of 1 pairs checked successfully."),
  ).toBeVisible();
  await expect(
    page.getByText("Consult a pharmacist about aspirin."),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("shows an accessible warning on both scheduled interaction occurrences", async ({
  page,
}) => {
  await page.route("**/api/auth/me/", (route) =>
    route.fulfill({
      json: { user: { id: 1, email: "member@example.com" } },
    }),
  );
  await page.route("**/api/saved-medications/**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            ...medicine,
            savedId: 1,
            savedAt: "2026-10-19",
            labelEffectiveDate: null,
            isStale: false,
          },
          {
            ...medicine,
            externalId: "second-label",
            displayName: "Aspirin",
            savedId: 2,
            savedAt: "2026-10-19",
            labelEffectiveDate: null,
            isStale: false,
          },
        ],
        pagination,
      },
    }),
  );
  await page.route("**/api/medications/interactions/check/", (route) =>
    route.fulfill({
      json: {
        status: "no_label_match",
        medications: [],
        findings: [],
        disclaimer: "No match does not prove safety.",
      },
    }),
  );
  await page.route("**/api/medications/schedule/", (route) =>
    route.fulfill({
      json: {
        schedule: {
          Monday: [
            {
              id: 11,
              name: "Ibuprofen Dye Free",
              time: "8:00 AM",
              food: "with food",
            },
            { id: 12, name: "Aspirin", time: "9:00 AM", food: "without food" },
          ],
          Tuesday: [],
          Wednesday: [],
          Thursday: [],
          Friday: [],
          Saturday: [],
          Sunday: [],
        },
        interactionWarnings: [
          {
            occurrenceKey: "11:0",
            day: "Monday",
            medicationName: "Ibuprofen Dye Free",
            otherMedicationName: "Aspirin",
            otherTime: "9:00 AM",
            matchedTerm: "aspirin",
            findings: [
              {
                sourceMedication: "Ibuprofen Dye Free",
                targetMedication: "Aspirin",
                matchedTerm: "aspirin",
                text: "Review these medicines with a pharmacist.",
                sourceUrl: "https://api.fda.gov/drug/label.json",
                labelEffectiveDate: null,
                datasetUpdatedAt: null,
              },
            ],
            disclaimer: "No match does not prove safety.",
          },
          {
            occurrenceKey: "12:0",
            day: "Monday",
            medicationName: "Aspirin",
            otherMedicationName: "Ibuprofen Dye Free",
            otherTime: "8:00 AM",
            matchedTerm: "aspirin",
            findings: [],
            disclaimer: "No match does not prove safety.",
          },
        ],
      },
    }),
  );

  await page.goto("/my-medication");
  await page.getByRole("button", { name: /Monday/ }).click();
  const warnings = page.getByRole("button", {
    name: /Potential interaction between/,
  });
  await expect(warnings).toHaveCount(2);
  await warnings.first().click();
  await expect(
    page.getByText(/Review these medicines with a pharmacist/),
  ).toBeVisible();
});

test("typing in search and account inputs keeps the page rendered", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/me/", (route) =>
    route.fulfill({ status: 401, json: {} }),
  );
  await page.goto("/");
  await page
    .getByRole("searchbox")
    .pressSequentially("ibuprofen aspirin", { delay: 30 });
  await expect(
    page.getByRole("heading", { name: "MedCheck", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByLabel("Email", { exact: true })
    .pressSequentially("member@example.com", { delay: 30 });
  await page
    .getByLabel("Password", { exact: true })
    .pressSequentially("test-password", { delay: 30 });
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
    "member@example.com",
  );
  expect(errors).toEqual([]);
});

test("unexpected rendering failures show recovery instead of a white page", async ({
  page,
}) => {
  await page.route("**/api/auth/me/", (route) =>
    route.fulfill({ status: 401, json: {} }),
  );
  let broken = true;
  await page.route("**/api/medications/?**", (route) =>
    route.fulfill({ json: { data: broken ? [null] : [medicine], pagination } }),
  );
  await page.goto("/search?q=ibuprofen");
  await expect(
    page.getByRole("heading", { name: "Something went wrong" }),
  ).toBeVisible();
  broken = false;
  await page.getByRole("button", { name: "Reload page" }).click();
  await expect(
    page.getByRole("link", { name: medicine.displayName }),
  ).toBeVisible();
});
