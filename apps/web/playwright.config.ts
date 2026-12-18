import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;
const isCI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // DES-5 / NFR-1: every slice is checked at phone width too.
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      // Stands in for OpenAI so tests never call the real AI (e2e/mock-openai.mjs).
      command: "node e2e/mock-openai.mjs",
      url: "http://localhost:3999/",
      reuseExistingServer: !isCI,
    },
    {
      // Stands in for Resend so tests never send real email (e2e/mock-resend.mjs).
      command: "node e2e/mock-resend.mjs",
      url: "http://localhost:3998/",
      reuseExistingServer: !isCI,
    },
    {
      // CI builds first, then serves the production build.
      command: isCI ? "npm run start" : "npm run dev",
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: !isCI,
      timeout: 120_000,
      env: {
        OPENAI_API_KEY: "test-openai-key",
        OPENAI_MODEL: "mock-model",
        OPENAI_BASE_URL: "http://localhost:3999/v1",
        RESEND_API_KEY: "test-resend-key",
        RESEND_API_URL: "http://localhost:3998",
        EMAIL_FROM_ADDRESS: "outreach@kimsplanner.test",
        EMAIL_REPLY_DOMAIN: "reply.kimsplanner.test",
        RESEND_RECEIVING_API_KEY: "test-resend-receiving-key",
        // base64 of "test-webhook-secret"; e2e/inquiries.spec.ts signs with it.
        RESEND_WEBHOOK_SECRET: "whsec_dGVzdC13ZWJob29rLXNlY3JldA==",
        SITE_URL: `http://localhost:${PORT}`,
      },
    },
  ],
});
