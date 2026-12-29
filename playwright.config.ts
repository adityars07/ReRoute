import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: ["apps/*/e2e/*.spec.ts"],
  timeout: 30000,
  use: {
    headless: true,
  },
  webServer: {
    command: "pnpm --filter @reroute/web preview --host 127.0.0.1 --port 4173",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env["CI"],
    timeout: 30000,
  },
});
