import { test, expect } from "@playwright/test";
import { E2E_IBAN, createCompanyWithSelfAsAdmin, loginAsPlatformAdmin } from "./helpers";

// SEPA-Lastschrift für die class-y-Rechnungen: Plattform-Admin hinterlegt die Gläubiger-ID,
// Firmen-Admin erteilt unter Abrechnung › „Nutzungsgebühren“ das Mandat im Seitenpanel (gesperrter Button erklärt sich),
// die Plattform sieht das Mandat in der Liste, danach widerruft der Firmen-Admin es wieder.

test("Lastschrift: Gläubiger-ID hinterlegen, Mandat erteilen und widerrufen", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("dialog", (dialog) => void dialog.accept());

  await loginAsPlatformAdmin(page);
  await createCompanyWithSelfAsAdmin(page);

  // 1. Plattform-Einstellungen: Gläubiger-ID beim Rechnungsaussteller (Formular in der Seitenleiste)
  await page.goto("/platform-settings");
  const name = page.locator("#issuer-name");
  await expect(page.getByTestId("issuer-summary")).toBeVisible();
  await page.getByTestId("issuer-edit").click();
  await expect(name).toBeVisible();
  if (!(await name.inputValue()).trim()) await name.fill("E2E Betreiberin");
  await page.locator("#issuer-creditor_id").fill("DE98ZZZ09999999999");
  const issuerForm = page.locator("form").filter({ has: page.locator("#issuer-creditor_id") });
  await issuerForm.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Absenderdaten gespeichert.")).toBeVisible();

  // 2. Firmen-Admin: Mandat erteilen (vorhandenes aus früheren Läufen erst widerrufen)
  await page.goto("/billing?tab=invoices");
  const card = page.getByTestId("sepa-mandate-card");
  await expect(card).toBeVisible();
  const revoke = card.getByTestId("sepa-revoke");
  if (await revoke.isVisible()) {
    await revoke.click();
    await page.getByTestId("sepa-revoke-popconfirm-confirm").click();
    await expect(card.getByText("Mandat widerrufen.", { exact: false })).toBeVisible();
  }

  // Kompakte Karte in der dritten Spalte, das Formular öffnet im Seitenpanel
  await card.getByTestId("sepa-setup").click();
  const panel = page.getByRole("dialog", { name: "Lastschrift einrichten" });
  await expect(panel).toBeVisible();
  await panel.locator("#sepa-iban").fill(E2E_IBAN);
  const activate = panel.getByTestId("sepa-activate");
  await expect(activate).toBeDisabled();
  await expect(activate).toHaveAccessibleDescription("Bitte erst dem Mandat zustimmen.");
  await activate.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Bitte erst dem Mandat zustimmen.");
  await expect(panel.getByText("DE98ZZZ09999999999", { exact: false }).first()).toBeVisible();
  // Kurzfassung sichtbar, voller Mandatstext aufklappbar
  await expect(panel.getByTestId("sepa-full-text")).toBeHidden();
  await panel.getByText("Vollständigen Mandatstext lesen").click();
  await expect(panel.getByTestId("sepa-full-text")).toContainText("Gläubiger-Identifikationsnummer DE98ZZZ09999999999");
  await panel.getByTestId("sepa-consent").check();
  await expect(activate).toBeEnabled();
  await activate.click();
  await expect(panel).toHaveCount(0);

  const reference = card.getByTestId("sepa-mandate-reference");
  await expect(reference).toHaveText(/^[A-Z0-9]+-[A-Z0-9]{8}-\d{2}$/);
  const ref = (await reference.textContent())!.trim();
  await expect(card.getByText("Lastschrift aktiv.", { exact: false })).toBeVisible();

  // 3. Plattform sieht das Mandat in den Einstellungen
  await page.goto("/platform-settings");
  const mandates = page.getByTestId("sepa-mandates-panel");
  await expect(mandates.getByText(ref)).toBeVisible();
  await expect(mandates.getByTestId("sepa-mandates-csv")).toBeEnabled();

  // 4. Firmen-Admin widerruft
  await page.goto("/billing?tab=invoices");
  await card.getByTestId("sepa-revoke").click();
  await page.getByTestId("sepa-revoke-popconfirm-confirm").click();
  await expect(card.getByText("Mandat widerrufen.", { exact: false })).toBeVisible();
  await expect(card.getByTestId("sepa-mandate-reference")).toHaveCount(0);
});
