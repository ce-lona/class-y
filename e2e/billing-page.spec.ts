import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, loginAsPlatformAdmin } from "./helpers";

// Abrechnung mit den Tabs Freelancer | Angestellte | Nutzungsgebühren (ohne Monats-Export):
// Listen-Schema je Tab, alte Links landen im passenden Tab, /invoices leitet auf Nutzungsgebühren.

test("Abrechnung: Tabs Freelancer, Angestellte und Nutzungsgebühren", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  await page.goto("/billing");
  const tabs = page.getByRole("tablist");
  await expect(tabs.getByRole("tab", { name: /Freelancer/ })).toHaveAttribute("aria-selected", "true");
  await expect(tabs.getByRole("tab", { name: /Export/ })).toHaveCount(0);
  // Listen-Schema: Stand des Monats, (Prüf-Card nur wenn etwas offen ist), Liste der Belege, Überweisung darunter
  for (const id of ["billing-month-head", "billing-created", "billing-transfer"]) {
    await expect(page.getByTestId(id)).toBeVisible();
  }

  // Alter Link auf die Lohnliste landet unter Angestellte.
  await page.goto("/billing?tab=payroll");
  await expect(page.getByRole("tab", { name: /Angestellte/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("billing-payroll")).toBeVisible();
  // Mit Tätigkeitsnachweisen dreispaltig (Offen | Erstellt | Lohnliste), ohne die schlichte Lohnliste.
  await expect(page.getByTestId("billing-col-payroll").or(page.getByTestId("billing-payroll-only"))).toBeVisible();

  // Nutzungsgebühren ohne Monatsauswahl.
  await page.goto("/invoices");
  await page.waitForURL("/billing?tab=invoices");
  await expect(page.getByRole("tab", { name: "Nutzungsgebühren" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("usage-current")).toBeVisible();
  await expect(page.getByTestId("usage-invoices")).toBeVisible();
  await expect(page.getByRole("group", { name: "Monat" })).toHaveCount(0);
});
