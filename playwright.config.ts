import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// E2E_PORT erlaubt einen zweiten Dev-Server (z. B. aus einem git worktree) neben Port 3000.
const port = process.env.E2E_PORT ?? "3000";
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "html",
  // In CI läuft `next dev`: Die erste Navigation auf eine Route kompiliert sie erst (bis ~5 s),
  // dann reichen die 5 s Standard-Timeout für expect nicht (z. B. Studio-Detailseite).
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  use: {
    baseURL,
    video: "retain-on-failure",
    trace: "retain-on-failure",
    // Willkommens-Dialog (Hilfe & Support) und einmalige Hinweise (Empfehlungsbonus) in allen Tests aus;
    // e2e/help.spec.ts bzw. e2e/referral.spec.ts schalten sie gezielt ein.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [
            { name: "class-y:e2e-skip-onboarding", value: "1" },
            { name: "class-y:e2e-skip-notices", value: "1" },
          ],
        },
      ],
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${port}`,
    url: baseURL,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
