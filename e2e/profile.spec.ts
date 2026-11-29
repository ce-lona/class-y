import { test, expect } from "@playwright/test";
import { loginAsPlatformAdmin, uniqueName } from "./helpers";

test("Stammdaten unter /profile ansehen, alle auf einmal bearbeiten und nach Reload erhalten", async ({
  page,
}) => {
  await loginAsPlatformAdmin(page);

  const fullName = uniqueName("E2E Trainer");
  const phone = "+49 170 9876543";
  const street = "Torstraße";
  const houseNumber = "42";
  const postalCode = "10119";
  const city = "Berlin";

  await page.goto("/profile");
  // Eine Seite ohne Tabs: Stammdaten, Verträge und Benachrichtigungen nebeneinander.
  await expect(page.getByRole("heading", { name: "Stammdaten", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vereinbarungen", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Benachrichtigungen", exact: true })).toBeVisible();

  // Ein Stift für die ganze Card: Werte werden an derselben Stelle zu Eingabefeldern.
  await page.getByRole("button", { name: "Stammdaten bearbeiten" }).click();

  await page.getByLabel("Vollständiger Name").fill(fullName);
  await page.getByLabel("Telefonnummer").fill(phone);
  await page.getByLabel("Straße", { exact: true }).fill(street);
  await page.getByLabel("Hausnummer").fill(houseNumber);
  await page.getByLabel("PLZ").fill(postalCode);
  await page.getByLabel("Ort", { exact: true }).fill(city);

  // Der § 19-Schalter erscheint nur im Bearbeitungsmodus.
  const kleinunternehmer = page.getByRole("switch", { name: "Kleinunternehmer nach § 19 UStG" });
  const nextChecked = !(await kleinunternehmer.isChecked());
  await kleinunternehmer.click();

  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Stammdaten gespeichert.")).toBeVisible();
  await expect(kleinunternehmer).toHaveCount(0);

  const main = page.getByRole("main");
  const expectSaved = async () => {
    await expect(main.getByText(fullName)).toBeVisible();
    await expect(main.getByText(phone)).toBeVisible();
    await expect(main.getByText(`${street} ${houseNumber}`)).toBeVisible();
    await expect(main.getByText(`${postalCode} ${city}`)).toBeVisible();
    await expect(main.getByText(nextChecked ? "Kleinunternehmer" : "Regelbesteuert", { exact: true })).toBeVisible();
  };
  await expectSaved();

  // Nach Reload bleiben die Werte erhalten
  await page.reload();
  await expectSaved();
});
