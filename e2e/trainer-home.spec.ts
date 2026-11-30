import { test, expect } from "@playwright/test";
import {
  createActiveTrainer,
  endTrainerContract,
  ensureAdminHasCompany,
  loginAsPlatformAdmin,
  uniqueName,
} from "./helpers";

test("Trainer-Übersicht: Start am Desktop, Begrüßung, Spalten, Kurs eintragen", async ({ page, browser }, testInfo) => {
  await loginAsPlatformAdmin(page);
  await ensureAdminHasCompany(page);
  const name = uniqueName("E2E Tina");
  const { trainer, context, email } = await createActiveTrainer(page, browser, testInfo, { name });

  try {
    // Trainer:innen landen am Desktop auf der Übersicht, „Übersicht“ ist in der Sidebar aktiv
    await trainer.setViewportSize({ width: 1440, height: 900 });
    await trainer.goto("/");
    await trainer.waitForURL("/home");
    await expect(trainer.getByTestId("trainer-home")).toBeVisible();
    await expect(trainer.getByRole("navigation").getByRole("link", { name: "Übersicht" })).toBeVisible();
    await expect(trainer.getByRole("heading", { level: 1 })).toContainText(name.split(" ")[0]);
    await expect(trainer.getByTestId("trainer-home-greeting")).not.toBeEmpty();

    // Drei Spalten: Diese Woche | Zu erledigen + Offene Vertretungen | Abrechnung
    await expect(trainer.getByTestId("trainer-home-week")).toBeVisible();
    await expect(trainer.getByTestId("trainer-home-todo")).toBeVisible();
    await expect(trainer.getByTestId("trainer-home-open-subs")).toBeVisible();
    await expect(trainer.getByTestId("trainer-home-billing")).toContainText("bisher");

    // „Meine Kurse“ aus der Wochen-Spalte
    await trainer.getByTestId("trainer-home-columns").getByRole("link", { name: "Meine Kurse" }).click();
    await expect(trainer).toHaveURL(/\/courses$/);

    // „Kurs eintragen“ öffnet den Drawer
    await trainer.goto("/home");
    await trainer.getByTestId("trainer-home").getByRole("button", { name: "Kurs eintragen" }).click();
    await expect(trainer.getByTestId("log-course-sheet")).toBeVisible();
  } finally {
    await context.close();
    await endTrainerContract(page, email);
  }
});
