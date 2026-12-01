import { test, expect } from "@playwright/test";
import {
  acceptContractOffer,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

test("Kurstypen anlegen, Wochen-Stundenplan veröffentlichen und als neue Version aktualisieren", async ({
  page,
}) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  const adminEmail = process.env.E2E_PLATFORM_ADMIN_EMAIL!;
  const courseTypeName = uniqueName("E2E Yoga");
  const studioName = uniqueName("E2E Plan Studio");

  // 1. Sicherstellen, dass es mindestens eine:n Trainer:in mit aktivem Vertrag gibt
  //    (Admin bietet sich selbst einen Vertrag an und nimmt ihn an — kein Mailpit nötig).
  await page.goto("/trainers");
  await expect(page.getByText("Lädt…")).toHaveCount(0);
  const activeTab = page.getByRole("button", { name: /^Aktiv\s+\d+/ });
  const hasActiveContract = await page
    .getByRole("row")
    // Der eigene Vertrag zählt: aktive Verträge anderer Test-Personen helfen hier nicht.
    .filter({ hasText: adminEmail })
    .filter({ hasText: "Aktiv" })
    .first()
    .isVisible();

  if (!hasActiveContract) {
    await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
    await page.getByLabel("E-Mail-Adresse der Person").fill(adminEmail);
    await page.getByLabel("Betrag (€)").fill("45,00");
    await page.getByLabel("Gültig ab").fill("2026-01-01");
    await page.getByRole("button", { name: "Angebot senden" }).click();
    await expect(page.getByText(/Angebot gesendet/)).toBeVisible();

    await page.goto("/profile?tab=contracts");
    const offer = page.getByRole("listitem").filter({ hasText: "45,00" }).first();
    await expect(offer.getByRole("button", { name: "Annehmen" })).toBeVisible();
    await acceptContractOffer(page, offer);
    await expect(page.getByText("Aktiv").first()).toBeVisible();
  } else {
    await expect(activeTab).toBeVisible();
  }

  // 2. Neues Studio anlegen, damit der Plan-Test isoliert ohne Alt-Plan startet
  await page.goto("/studios");
  await page.getByRole("button", { name: "Neues Studio" }).click();
  await page.getByLabel("Name").fill(studioName);
  await page.getByRole("button", { name: "Studio anlegen" }).click();
  await expect(page.getByRole("link", { name: studioName })).toBeVisible();

  // 3. Kurstyp unter Einstellungen → Konfiguration anlegen
  await page.goto("/settings?tab=config");
  await page.getByRole("button", { name: "Neuer Kurstyp" }).click();
  await page.getByLabel("Kursname").fill(courseTypeName);
  await page.getByLabel("Eigene Dauer (Min.)").fill("60");
  await page.getByLabel("Eigene Dauer (Min.)").press("Enter");
  await page.getByRole("button", { name: "Kurstyp anlegen" }).click();
  await expect(page.getByText(courseTypeName)).toBeVisible();

  // 4. Zu den Kursplänen, Studio auswählen und Version 1 veröffentlichen
  await page.goto("/plans");
  await page.getByRole("button", { name: studioName }).click();
  await page.waitForURL(/[?&]studio=/);
  await expect(page.getByText("Noch kein Kursplan für dieses Studio.")).toBeVisible();

  await page.getByRole("button", { name: "Kursplan anlegen" }).click();
  await page.locator("#plan-valid-from").fill("2026-12-01");
  await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
  await page.locator("#slot-start").fill("18:00");
  await page.locator("#slot-end").fill("19:00");
  await page.locator("#slot-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  // Trainer:in wählen (keine Vorauswahl mehr)
  await page.locator("#slot-trainer").click();
  await page.getByRole("option").first().click();
  await page.getByTestId("slot-add-dialog").getByRole("button", { name: "Hinzufügen", exact: true }).click();

  await page.getByRole("button", { name: "Vorschau & veröffentlichen" }).click();
  await page.getByTestId("plan-preview").getByRole("button", { name: "Jetzt veröffentlichen" }).click();
  await expect(page.getByText("Neue Kursplan-Version veröffentlicht.")).toBeVisible();
  await expect(page.getByText(courseTypeName).first()).toBeVisible();
  await expect(page.getByText("18:00 – 19:00").first()).toBeVisible();
  await expect(page.getByText("1 Kurs / Woche").first()).toBeVisible();

  // 5. Bearbeiten-Modus öffnen (bestehender Slot ist vorbefüllt), zweiten Slot ergänzen & Version 2 veröffentlichen
  await page.getByRole("button", { name: "Kursplan ändern" }).click();
  await page.locator("#plan-valid-from").fill("2027-01-01");
  await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
  await page.getByRole("radio", { name: "Mittwoch" }).click();
  await page.locator("#slot-start").fill("07:30");
  await page.locator("#slot-end").fill("08:30");
  await page.locator("#slot-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  // Trainer:in wählen (keine Vorauswahl mehr)
  await page.locator("#slot-trainer").click();
  await page.getByRole("option").first().click();
  await page.getByTestId("slot-add-dialog").getByRole("button", { name: "Hinzufügen", exact: true }).click();

  // Klick auf einen Kurs öffnet den Bearbeiten-Dialog; Löschen fragt per Popconfirm nach
  const slotDialog = page.getByTestId("slot-edit-dialog");
  await page.getByRole("button", { name: `${courseTypeName}, Mittwoch 07:30–08:30 bearbeiten` }).click();
  await slotDialog.getByRole("button", { name: "Löschen" }).click();
  await page.getByTestId("slot-delete-confirm").getByRole("button", { name: "Löschen" }).click();
  await expect(slotDialog).toBeHidden();
  await expect(page.locator('[data-marker="new"]')).toHaveCount(0);

  // Slot erneut über den Dialog hinzufügen und danach im Bearbeiten-Dialog die Endzeit ändern
  const addDialog = page.getByTestId("slot-add-dialog");
  await page.getByRole("button", { name: "Kurs hinzufügen" }).click();
  await addDialog.getByRole("radio", { name: "Mittwoch" }).click();
  await addDialog.locator("#slot-start").fill("07:30");
  await addDialog.locator("#slot-end").fill("08:30");
  await addDialog.locator("#slot-course-type").click();
  await page.getByRole("option", { name: new RegExp(courseTypeName) }).click();
  // Trainer:in wählen (keine Vorauswahl mehr)
  await addDialog.locator("#slot-trainer").click();
  await page.getByRole("option").first().click();
  await addDialog.getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await expect(addDialog).toBeHidden();
  await page.getByRole("button", { name: `${courseTypeName}, Mittwoch 07:30–08:30 bearbeiten` }).click();
  await slotDialog.locator("#edit-slot-end").fill("08:45");
  await slotDialog.getByRole("button", { name: "Änderung übernehmen" }).click();
  await expect(slotDialog).toBeHidden();
  await expect(page.getByRole("button", { name: `${courseTypeName}, Mittwoch 07:30–08:45 bearbeiten` })).toBeVisible();

  // Neuer Slot ist im Raster markiert; die Vorschau listet ihn als Änderung (+)
  await expect(page.locator('[data-marker="new"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Vorschau & veröffentlichen" }).click();
  const preview = page.getByTestId("plan-preview");
  await expect(preview.getByText("+", { exact: true })).toBeVisible();
  await preview.getByRole("button", { name: "Jetzt veröffentlichen" }).click();
  await expect(page.getByText("Neue Kursplan-Version veröffentlicht.")).toBeVisible();
  await expect(page.getByText("2 Kurse / Woche").first()).toBeVisible();
  await expect(page.getByText("07:30 – 08:45").first()).toBeVisible();
});
