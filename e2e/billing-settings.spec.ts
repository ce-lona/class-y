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

  // Prüffrist außerhalb 1–14 wird abgelehnt.
  await credit.locator("#billing-review-days").fill("30");
  await credit.locator("#billing-review-days").press("Enter");
  await expect(credit.getByText("Bitte eine ganze Zahl von 1 bis 14 eingeben.")).toBeVisible();
  await credit.locator("#billing-review-days").fill("4");
  await credit.locator("#billing-review-days").press("Enter");

  // Tätigkeitsnachweis: Rückfrage mit Preis, Abbrechen lässt ihn aus.
  const statements = credit.getByRole("switch", { name: "Tätigkeitsnachweis für Angestellte" });
  if ((await statements.getAttribute("aria-checked")) === "true") await statements.click();
  await statements.click();
  const dialog = page.getByRole("dialog", { name: "Tätigkeitsnachweise einschalten?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(statements).toHaveAttribute("aria-checked", "false");

  await page.reload();
  await expect(page.getByTestId("billing-credit").locator("#billing-run-day")).toHaveValue("5");
  await expect(page.getByTestId("billing-credit").locator("#billing-review-days")).toHaveValue("4");

  // Nummernkreis nach Monat und Abrechnungsnummer: Beispiel passt sich an, danach zurück.
  const scheme = page.getByTestId("billing-credit").getByRole("radiogroup", { name: "Nummernkreis" });
  await scheme.getByRole("radio", { name: "Monat + Abrechnungsnr." }).click();
  await expect(page.getByTestId("billing-credit").getByText(/^G-.+-\d{4}-\d{2}-1234$/)).toBeVisible();
  await scheme.getByRole("radio", { name: "Fortlaufend" }).click();
  await expect(scheme.getByRole("radio", { name: "Fortlaufend" })).toHaveAttribute("aria-checked", "true");

  // Für andere Tests wieder auf den Standard: manuell, 3 Tage Prüffrist.
  const credit2 = page.getByTestId("billing-credit");
  await credit2.getByRole("switch", { name: "Automatisch erstellen" }).click();
  await expect(credit2.getByRole("switch", { name: "Automatisch erstellen" })).toHaveAttribute("aria-checked", "false");
  await credit2.locator("#billing-review-days").fill("3");
  await credit2.locator("#billing-review-days").press("Enter");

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
