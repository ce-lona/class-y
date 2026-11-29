import { test, expect } from "@playwright/test";
import { ensureAdminHasCompany, loginAsPlatformAdmin } from "./helpers";

// Abrechnung mit den Tabs Freelancer | Angestellte | Nutzungsgebühren (ohne Monats-Export):
// Blöcke je Tab, alte Links landen im passenden Tab, /invoices leitet auf Nutzungsgebühren.

test("Abrechnung: Tabs Freelancer, Angestellte und Nutzungsgebühren", async ({ page }) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);

  await page.goto("/billing");
  const tabs = page.getByRole("tablist");
  await expect(tabs.getByRole("tab", { name: /Freelancer/ })).toHaveAttribute("aria-selected", "true");
  await expect(tabs.getByRole("tab", { name: /Export/ })).toHaveCount(0);
  for (const id of ["billing-month-head", "billing-blocked", "billing-changed", "billing-fresh", "billing-created", "billing-transfer"]) {
    await expect(page.getByTestId(id)).toBeVisible();
  }

  // Alter Link auf die Lohnliste landet unter Angestellte.
  await page.goto("/billing?tab=payroll");
  await expect(page.getByRole("tab", { name: /Angestellte/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("billing-payroll")).toBeVisible();

  // Nutzungsgebühren ohne Monatsauswahl.
  await page.goto("/invoices");
  await page.waitForURL("/billing?tab=invoices");
  await expect(page.getByRole("tab", { name: "Nutzungsgebühren" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("usage-current")).toBeVisible();
  await expect(page.getByTestId("usage-invoices")).toBeVisible();
  await expect(page.getByRole("group", { name: "Monat" })).toHaveCount(0);
});
