import { defineConfig } from "@playwright/test";

const PORT = 3210;

// Smoke test against the production build. The API routes are mocked in the
// spec, so the run needs no network and no CelesTrak.
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 800 },
    // The service worker would answer the mocked API routes from its cache
    serviceWorkers: "block",
    launchOptions: {
      // Software WebGL so the scene renders on machines without a GPU
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    },
  },
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
  },
});
