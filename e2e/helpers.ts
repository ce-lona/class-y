import {
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
  expect,
} from "@playwright/test";

/** Neues Passwort auf /reset-password eingeben (Feld + Wiederholung). */
export async function fillNewPassword(page: Page, password: string) {
  await page.getByLabel("Neues Passwort").fill(password);
  await page.getByLabel("Passwort wiederholen").fill(password);
}

export async function loginAsPlatformAdmin(page: Page) {
  const email = process.env.E2E_PLATFORM_ADMIN_EMAIL;
  const password = process.env.E2E_PLATFORM_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "E2E_PLATFORM_ADMIN_EMAIL / E2E_PLATFORM_ADMIN_PASSWORD fehlen in .env.local",
    );
  }

  await page.goto("/login");
  await page.getByLabel("E-Mail-Adresse").fill(email);
  await page.getByLabel("Passwort", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Anmelden" }).click();
  // Platform-Admins werden von "/" direkt weitergeleitet; die E-Mail ist dort nur kurz sichtbar.
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await expect(page.getByRole("button", { name: "Konto-Menü" })).toBeVisible();
}

/** Abmelden über das Avatar-Menü unten in der Sidebar. */
export async function logout(page: Page) {
  await page.getByRole("button", { name: "Konto-Menü" }).click();
  await page.getByRole("menuitem", { name: "Abmelden" }).click();
}

export function uniqueName(prefix: string) {
  return `${prefix} ${Date.now()}`;
}

/**
 * Legt in der geöffneten Studios-Ansicht ein Studio an und bestätigt ggf. den
 * Preisänderungs-Dialog (ab dem 2. Studio).
 */
export async function createStudioInSettings(
  page: Page,
  studioName: string,
  scope: Page | Locator = page,
) {
  await scope.getByRole("button", { name: "Neues Studio" }).click();
  const drawer = page.getByRole("dialog", { name: "Neues Studio" });
  await drawer.getByLabel("Name").fill(studioName);
  await drawer.getByRole("button", { name: "Studio anlegen" }).click();
  const priceConfirm = page.getByTestId("studio-price-confirm");
  try {
    await priceConfirm.waitFor({ state: "visible", timeout: 2_000 });
    await priceConfirm.getByTestId("studio-price-confirm-submit").click();
  } catch {
    // Erstes Studio oder extra_studio_fee = 0 → kein Preis-Dialog
  }
  await expect(drawer).toHaveCount(0);
}

/** Stellt sicher, dass der eingeloggte Platform-Admin Company-Admin mindestens einer Company ist. */
export async function ensureAdminHasCompany(page: Page) {
  await page.goto("/trainers");
  const offerButton = page.getByRole("button", { name: "Vereinbarung anbieten" });
  try {
    await expect(offerButton).toBeVisible({ timeout: 5_000 });
    return;
  } catch {
    // keine Company → per UI anlegen und sich selbst als Admin eintragen
  }
  await createCompanyWithSelfAsAdmin(page);
}

/**
 * Legt eine neue Firma an und trägt den eingeloggten Platform-Admin als Company-Admin ein. Eigene
 * Firmen stehen in der Firmenauswahl vorn, die neue (oder eine andere eigene) ist danach also aktiv.
 * Für Tests, die echte Company-Admin-Rechte brauchen (z. B. SEPA-Mandat): `ensureAdminHasCompany`
 * reicht dort nicht, weil Plattform-Admins „Vereinbarung anbieten“ auch in fremden Firmen sehen und
 * der Test in einem eigenen Shard nicht darauf zählen kann, dass companies.spec vorher lief.
 */
export async function createCompanyWithSelfAsAdmin(page: Page) {
  const offerButton = page.getByRole("button", { name: "Vereinbarung anbieten" });
  const companyName = uniqueName("E2E Vertrags-Firma");
  await page.goto("/companies");
  await page.getByRole("button", { name: "Neue Firma" }).click();
  await page.getByLabel("Name").fill(companyName);
  await page.getByRole("button", { name: "Firma anlegen" }).click();
  await page.getByRole("link", { name: new RegExp(companyName) }).click();
  await page.getByRole("button", { name: "Einladen" }).click();
  await page.locator("#admin-email").fill(process.env.E2E_PLATFORM_ADMIN_EMAIL!);
  await page.getByRole("button", { name: "Admin hinzufügen" }).click();
  await expect(page.getByText(process.env.E2E_PLATFORM_ADMIN_EMAIL!)).toBeVisible();
  await page.goto("/trainers");
  await expect(offerButton).toBeVisible();
}

/**
 * Personal: Person über die Suche finden. Offene Personen stehen in der Prüf-Card, die sonst nur drei
 * Zeilen zeigt; mit Suche sind alle Treffer sichtbar.
 */
export async function findTeamRow(page: Page, text: string): Promise<Locator> {
  await page.getByRole("searchbox", { name: "Name, E-Mail oder Studio suchen…" }).fill(text);
  if (text.includes("@")) {
    return page.getByTestId("team-row").filter({ has: page.locator(`[title="${text}"]`) });
  }
  return page.getByTestId("team-row").filter({ hasText: text });
}

/** Stellt sicher, dass der eingeloggte Admin einen aktiven eigenen Vertrag hat (ohne Mailpit). */
export async function ensureOwnActiveContract(page: Page, adminEmail: string, amount = "40,00") {
  await page.goto("/profile?tab=contracts");
  await expect(page.getByText("Lädt…")).toHaveCount(0);
  if (await page.locator("#contracts").getByText("Aktiv", { exact: true }).first().isVisible()) {
    return;
  }
  await page.goto("/trainers");
  await page.getByRole("button", { name: "Vereinbarung anbieten" }).click();
  await page.getByLabel("E-Mail-Adresse der Person").fill(adminEmail);
  await page.getByLabel("Betrag (€)").fill(amount);
  await page.getByLabel("Gültig ab").fill("2026-01-01");
  await page.getByRole("button", { name: "Angebot senden" }).click();
  await expect(page.getByText(/Angebot gesendet/)).toBeVisible();

  await page.goto("/profile?tab=contracts");
  const offer = page.getByRole("listitem").filter({ hasText: amount }).first();
  await expect(offer.getByRole("button", { name: "Annehmen" })).toBeVisible();
  await acceptContractOffer(page, offer);
  await expect(page.locator("#contracts").getByText("Aktiv", { exact: true }).first()).toBeVisible();
}

export function uniqueEmail(prefix: string) {
  return `${prefix}-${Date.now()}@example.test`;
}

const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

/**
 * Liest den Einladungslink (token_hash → /auth/confirm) aus der lokalen Mailpit-Instanz.
 * Funktioniert nur gegen den lokalen Supabase-Stack (`supabase start`).
 */
export async function getInviteLink(email: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const search = await fetch(
          `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
        ).then((r) => r.json());
        const id = search.messages?.[0]?.ID;
        if (!id) return undefined;
        const message = await fetch(`${MAILPIT_URL}/api/v1/message/${id}`).then((r) => r.json());
        const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(message.HTML ?? "")?.[1];
        link = href?.replace(/&amp;/g, "&");
        return link;
      },
      { message: `Einladungsmail an ${email} in Mailpit`, timeout: 15_000 },
    )
    .toBeTruthy();
  return link!;
}

/**
 * Öffnet einen Link aus einer Einladungs- oder Reset-Mail. /auth/confirm löst beim bloßen Öffnen nichts
 * ein (Schutz vor Link-Vorschauen), sondern zeigt die Zwischenseite /auth/accept; erst der Button löst ein.
 */
export async function openEmailLink(page: Page, link: string) {
  // Mail-Links zeigen auf site_url (Port 3000); mit E2E_PORT (Dev-Server aus einem Worktree)
  // auf denselben Server umbiegen, sonst landet die Trainer:in auf dem anderen Checkout.
  const url = new URL(link);
  if (process.env.E2E_PORT && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    url.hostname = "localhost";
    url.port = process.env.E2E_PORT;
  }
  await page.goto(url.toString());
  await page.waitForURL(/\/auth\/accept/);
  await page
    .getByRole("button", { name: /^(Einladung annehmen|Weiter zum neuen Passwort|Adresse bestätigen|Bestätigen)$/ })
    .click();
}

/**
 * Legt per Vertragsangebot eine neue Trainer:in an, die das Angebot annimmt (lokaler Stack mit
 * Mailpit nötig). Der eingeloggte Platform-Admin muss Company-Admin sein (ensureAdminHasCompany).
 * Liefert die Seite der Trainer:in in einem eigenen Browser-Kontext.
 */
export async function createActiveTrainer(
  adminPage: Page,
  browser: Browser,
  testInfo: TestInfo,
  options: { showOnboarding?: boolean; showNotices?: boolean; name?: string } = {},
): Promise<{ trainer: Page; context: BrowserContext; email: string }> {
  const email = uniqueEmail("e2e-trainer");
  const amount = "41,00";
  await adminPage.goto("/trainers");
  await adminPage.getByRole("button", { name: "Vereinbarung anbieten" }).click();
  await adminPage.getByLabel("E-Mail-Adresse der Person").fill(email);
  await adminPage.getByLabel("Betrag (€)").fill(amount);
  await adminPage.getByLabel("Gültig ab").fill(new Date().toISOString().slice(0, 10));
  await adminPage.getByRole("button", { name: "Angebot senden" }).click();
  await expect(adminPage.getByText("Einladung und Angebot gesendet.")).toBeVisible();

  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    // Ohne Skip-Flag erscheint der Willkommens-Dialog wie bei echten neuen Konten; einmalige
    // Hinweise (Empfehlungsbonus) nur mit showNotices.
    storageState: options.showOnboarding
      ? {
          cookies: [],
          origins: options.showNotices
            ? []
            : [
                {
                  origin: String(testInfo.project.use.baseURL),
                  localStorage: [{ name: "class-y:e2e-skip-notices", value: "1" }],
                },
              ],
        }
      : testInfo.project.use.storageState,
    recordVideo: { dir: testInfo.outputPath("trainer-video") },
  });
  const trainer = await context.newPage();
  await openEmailLink(trainer, await getInviteLink(email));
  await fillNewPassword(trainer, `E2e-${Date.now()}`);
  await trainer.getByRole("button", { name: "Neues Passwort setzen" }).click();
  await trainer.waitForURL("/");

  await trainer.goto("/profile");
  const offer = trainer.getByRole("listitem").filter({ hasText: amount });
  await acceptContractOffer(trainer, offer, { name: options.name });
  await expect(offer).toContainText("Aktiv");
  return { trainer, context, email };
}

/**
 * Beendet den Vertrag einer mit createActiveTrainer angelegten Person wieder, damit andere
 * Specs (die nach "irgendeinem aktiven Vertrag" suchen) nicht über sie stolpern.
 */
export async function endTrainerContract(adminPage: Page, email: string) {
  await adminPage.goto("/trainers");
  const row = await findTeamRow(adminPage, email);
  await endContractInDrawer(adminPage, row);
}

/**
 * Personal / Trainer:innen: Zeile anklicken öffnet das Seitenpanel, dort „Beenden“ mit
 * Rückfrage „Ja, beenden“.
 */
export async function endContractInDrawer(adminPage: Page, row: Locator) {
  await row.click();
  const panel = adminPage.getByTestId("person-panel");
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Beenden", exact: true }).click();
  await panel.getByRole("button", { name: "Ja, beenden" }).click();
  await expect(panel.getByRole("button", { name: "Beenden", exact: true })).toHaveCount(0);
  await adminPage.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
}

/** Profil › Verträge: beendete/abgelehnte Verträge stehen eingeklappt unter „Frühere Verträge“. */
export async function openEarlierContracts(page: Page) {
  const earlier = page.getByTestId("my-contracts-earlier");
  if (!(await earlier.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await earlier.locator("summary").click();
  }
}

/** Gültige Test-IBAN (Prüfziffer korrekt). */
export const E2E_IBAN = "DE02 1203 0000 0000 2020 51";

/**
 * Nimmt ein Vertragsangebot an: „Annehmen“ öffnet das Formular mit Pflicht-Stammdaten
 * (Name, Anschrift, IBAN; bei Freiberufler:innen Steuernummer + Zustimmung zum
 * Gutschriftverfahren).
 */
export async function acceptContractOffer(
  page: Page,
  offer: Locator,
  data: { name?: string; kleinunternehmer?: boolean } = {},
) {
  await offer.getByRole("button", { name: "Annehmen" }).click();
  const dialog = page.getByRole("dialog", { name: "Vereinbarung annehmen" });
  await expect(dialog).toBeVisible();
  // Vorhandene Stammdaten (z.B. des Admin-Kontos) bleiben stehen, nur leere Felder werden gefüllt.
  const fillIfEmpty = async (label: string, value: string) => {
    const field = dialog.getByLabel(label, { exact: true });
    if (!(await field.inputValue())) await field.fill(value);
  };
  await fillIfEmpty("Vollständiger Name", data.name ?? "E2E Trainer:in");
  await fillIfEmpty("Straße", "Teststraße");
  await fillIfEmpty("Hausnummer", "1");
  await fillIfEmpty("PLZ", "70173");
  await fillIfEmpty("Ort", "Stuttgart");
  await dialog.getByLabel("IBAN").fill(E2E_IBAN);
  const taxNumber = dialog.getByLabel("Steuernummer", { exact: true });
  if (await taxNumber.isVisible()) {
    await taxNumber.fill("99/123/45678");
    await dialog.getByLabel(/Gutschriftverfahren/).check();
    // § 19 UStG ist für neue Personen standardmäßig an; Specs mit USt-Beträgen schalten ihn ab.
    if (data.kleinunternehmer !== undefined) {
      await dialog.getByLabel(/Kleinunternehmer:in nach § 19 UStG/).setChecked(data.kleinunternehmer);
    }
  }
  await dialog.getByRole("button", { name: "Vereinbarung annehmen" }).click();
  await expect(dialog).toHaveCount(0);
}

/**
 * „Kurs eintragen“ ohne Plan (auf /courses/log oder im Sheet): Datum (optional, ISO), „Kurs ohne
 * Plan erfassen“ aufklappen, Studio und Kursart wählen (Pills bis drei Optionen, sonst Pill mit
 * Auswahl), Zeiten, optional TN und Notiz, speichern. Status ergibt sich aus der Zeit.
 */
export async function logAdHocCourse(
  page: Page,
  o: {
    studio: string;
    courseType: string;
    start: string;
    end: string;
    date?: string;
    participants?: string;
    note?: string;
  },
) {
  if (o.date) {
    await page.getByTestId("log-date-pick").click();
    const modal = page.getByTestId("log-date-modal");
    await modal.locator("#log-date").fill(o.date);
    // Gleiches Datum wie vorher ändert nichts, dann schließt das Modal nicht von selbst.
    if (await modal.count()) await modal.getByRole("button", { name: "Schließen" }).click();
    await expect(modal).toHaveCount(0);
  }
  const adhoc = page.getByTestId("log-adhoc");
  await adhoc.getByRole("button", { name: "Kurs ohne Plan erfassen" }).click();
  await pickChoice(page, adhoc, "adhoc-studio", o.studio);
  await page.locator("#adhoc-start").fill(o.start);
  await page.locator("#adhoc-end").fill(o.end);
  await pickChoice(page, adhoc, "adhoc-course-type", o.courseType);
  if (o.participants) await page.locator("#log-participants").fill(o.participants);
  if (o.note) {
    await page.getByRole("button", { name: "Notiz hinzufügen" }).click();
    await page.locator("#log-notes").fill(o.note);
  }
  await page.getByTestId("log-save").click();
}

/** Auswahl in einer ChoicePills-Gruppe (Radio) oder einer SelectPill (Sheet mit Optionen). */
export async function pickChoice(page: Page, scope: Locator, selectTestId: string, name: string) {
  const select = scope.getByTestId(selectTestId);
  if (await select.count()) {
    await select.click();
    await page.getByRole("listbox").getByRole("option", { name: new RegExp(name) }).click();
  } else {
    await scope.getByRole("radio", { name: new RegExp(name) }).click();
  }
}

/** Meine Kurse, aktueller Monat: auf „Vorbei“ umschalten (bestätigte Kurse von heute stehen dort). */
export async function showPastCourses(page: Page) {
  const direction = page.getByTestId("list-direction");
  await direction.getByRole("radio", { name: "Vorbei" }).click();
  await expect(direction.getByRole("radio", { name: "Vorbei" })).toHaveAttribute("aria-checked", "true");
}

/**
 * Lange Listen der Abrechnung (Freelancer) zeigen zuerst nur 10 Zeilen, der Rest steht hinter
 * „Alle N anzeigen“. Wartet, bis `row` sichtbar ist, und klappt dazu nacheinander die zugeklappten
 * Listen auf, solange die Zeile fehlt.
 */
export async function revealBillingRow(page: Page, row: Locator) {
  const collapsed = page
    .getByTestId(/^billing-(review|corrections|fresh|created)-toggle$/)
    .and(page.locator('[aria-expanded="false"]'));
  await expect(async () => {
    if ((await row.count()) === 0 && (await collapsed.count()) > 0) await collapsed.first().click();
    await expect(row.first()).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}
