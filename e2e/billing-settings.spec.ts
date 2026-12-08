import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, loginAsPlatformAdmin } from "./helpers";

// Einstellungen › Abrechnung (Variante D): Automatisch erstellen mit Stichtag, Prüffrist,
// Tätigkeitsnachweis mit Preis-Rückfrage, Provision mit eigenem Zeitfenster (anlegen, bearbeiten,
// löschen mit Rückfrage). Läuft gegen den lokalen Stack bzw. in der CI.

test("Einstellungen › Abrechnung: Gutschriften, Tätigkeitsnachweis, Provisionsfenster", async ({ page }) => {
  test.setTimeout(120_000);
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  await page.goto("/settings?section=billing");
  const credit = page.getByTestId("billing-credit");
  await expect(credit.getByRole("heading", { name: "Gutschriften", exact: true })).toBeVisible();

  // Automatisch erstellen: Stichtag erscheint nur, wenn eingeschaltet.
  const auto = credit.getByRole("switch", { name: "Automatisch erstellen" });
  if ((await auto.getAttribute("aria-checked")) === "true") await auto.click();
  await expect(credit.locator("#billing-run-day")).toHaveCount(0);
  await auto.click();
  await expect(auto).toHaveAttribute("aria-checked", "true");
  await credit.locator("#billing-run-day").fill("5");
  await credit.locator("#billing-run-day").press("Enter");
  await expect(credit.getByLabel("Gespeichert")).toBeVisible();

  // Prüffrist außerhalb 1–15 wird abgelehnt; eine Änderung fragt nach (Abbrechen setzt das Feld zurück).
  const reviewDays = credit.locator("#billing-review-days");
  // Gespeicherten Wert vor der ungültigen Eingabe merken (Abbrechen setzt auf ihn zurück).
  const before = await reviewDays.inputValue();
  await reviewDays.fill("0");
  await reviewDays.press("Enter");
  await expect(credit.getByText("Bitte eine ganze Zahl von 1 bis 15 eingeben.")).toBeVisible();
  const target = before === "14" ? "12" : "14";
  await page.getByTestId("billing-credit").locator("#billing-review-days").fill(target);
  await page.getByTestId("billing-credit").locator("#billing-review-days").press("Enter");
  const reviewDialog = page.getByRole("dialog", { name: /^Prüffrist von \d+ auf \d+ Tage ändern\?$/ });
  await expect(reviewDialog).toContainText("Bereits ausgestellte behalten ihre Frist.");
  await reviewDialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(page.getByTestId("billing-credit").locator("#billing-review-days")).toHaveValue(before);
  await page.getByTestId("billing-credit").locator("#billing-review-days").fill("14");
  await page.getByTestId("billing-credit").locator("#billing-review-days").press("Enter");
  if (before !== "14") {
    await page.getByRole("dialog", { name: /^Prüffrist von/ }).getByRole("button", { name: "Ändern" }).click();
  }

  // Tätigkeitsnachweis: Rückfrage mit Preis beim Ein- und Ausschalten; Abbrechen lässt Zustand unverändert.
  const statements = credit.getByRole("switch", { name: "Tätigkeitsnachweis für Angestellte" });
  if ((await statements.getAttribute("aria-checked")) === "true") {
    await statements.click();
    const offDialog = page.getByRole("dialog", { name: "Tätigkeitsnachweise ausschalten?" });
    await expect(offDialog).toBeVisible();
    await offDialog.getByRole("button", { name: "Ausschalten" }).click();
    await expect(statements).toHaveAttribute("aria-checked", "false");
  }
  await statements.click();
  const dialog = page.getByRole("dialog", { name: "Tätigkeitsnachweise einschalten?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(statements).toHaveAttribute("aria-checked", "false");

  // Einschalten bestätigen, danach Ausschalten mit Preis-Rückfrage bestätigen.
  await statements.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Einschalten" }).click();
  await expect(statements).toHaveAttribute("aria-checked", "true");
  await statements.click();
  const offDialog = page.getByRole("dialog", { name: "Tätigkeitsnachweise ausschalten?" });
  await expect(offDialog).toBeVisible();
  await offDialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(statements).toHaveAttribute("aria-checked", "true");
  await statements.click();
  await expect(offDialog).toBeVisible();
  await offDialog.getByRole("button", { name: "Ausschalten" }).click();
  await expect(statements).toHaveAttribute("aria-checked", "false");

  await page.reload();
  await expect(page.getByTestId("billing-credit").locator("#billing-run-day")).toHaveValue("5");
  await expect(page.getByTestId("billing-credit").locator("#billing-review-days")).toHaveValue("14");

  // Ausstellungsdatum: Pills, danach zurück auf den Standard „1. Folgemonat“.
  const issueDate = page.getByTestId("billing-issue-date");
  await issueDate.getByRole("radio", { name: "Monatsletzter" }).click();
  await expect(issueDate.getByRole("radio", { name: "Monatsletzter" })).toHaveAttribute("aria-checked", "true");
  await issueDate.getByRole("radio", { name: "1. Folgemonat" }).click();
  await expect(issueDate.getByRole("radio", { name: "1. Folgemonat" })).toHaveAttribute("aria-checked", "true");

  // Nummernkreise: Beispiel unter dem Feld, Fehler bei ungültiger Vorlage, Verwerfen.
  const numbers = page.getByTestId("billing-numbers-editor");
  const creditTpl = numbers.locator("#numtpl-number_tpl_credit");
  const original = await creditTpl.inputValue();
  await expect(numbers.getByTestId("numtpl-number_tpl_credit-hint")).not.toContainText("Braucht");
  await creditTpl.fill("G-{YYYY}-{MM}");
  await expect(numbers.getByTestId("numtpl-number_tpl_credit-hint")).toContainText("Braucht {NR:4} oder {ABRNR}");
  await expect(numbers.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await numbers.getByRole("button", { name: "Verwerfen" }).click();
  await expect(creditTpl).toHaveValue(original);

  // Für andere Tests wieder auf den Standard: manuell, 10 Tage Prüffrist.
  const credit2 = page.getByTestId("billing-credit");
  await credit2.getByRole("switch", { name: "Automatisch erstellen" }).click();
  await expect(credit2.getByRole("switch", { name: "Automatisch erstellen" })).toHaveAttribute("aria-checked", "false");
  await credit2.locator("#billing-review-days").fill("10");
  await credit2.locator("#billing-review-days").press("Enter");
  await page.getByRole("dialog", { name: "Prüffrist von 14 auf 10 Tage ändern?" }).getByRole("button", { name: "Ändern" }).click();
  await expect(credit2.locator("#billing-review-days")).toHaveValue("10");

  // Provision: eigenes Zeitfenster anlegen, bearbeiten, löschen.
  const provision = page.getByTestId("billing-provision");
  const toggle = provision.getByRole("switch", { name: "Provision nach Teilnehmerzahl" });
  if ((await toggle.getAttribute("aria-checked")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  const rowsBefore = await provision.locator("tbody tr").count();

  await provision.getByRole("button", { name: "+ Zeitfenster" }).click();
  await provision.getByLabel("von").fill("06:00");
  await provision.getByLabel("bis").fill("07:00");
  await provision.getByLabel("Alle Studios").last().fill("12");
  await provision.getByRole("button", { name: "Übernehmen" }).click();
  await expect(provision.locator("tbody tr")).toHaveCount(rowsBefore + 1);
  const row = provision.locator("tbody tr", { hasText: "06:00" });
  await expect(row).toContainText("12");

  await row.getByRole("button", { name: "Bearbeiten" }).click();
  await provision.getByLabel("Alle Studios").first().fill("15");
  await provision.getByRole("button", { name: "Übernehmen" }).click();
  await expect(provision.locator("tbody tr", { hasText: "06:00" })).toContainText("15");

  await provision.locator("tbody tr", { hasText: "06:00" }).getByRole("button", { name: "Löschen" }).click();
  await page.getByRole("dialog", { name: "Löschen?" }).getByRole("button", { name: "Ja" }).click();
  await expect(provision.locator("tbody tr")).toHaveCount(rowsBefore);
});
