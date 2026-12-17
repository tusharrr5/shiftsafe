import { defineConfig } from '@playwright/test';

// Browser tests run against the local dev stack (Vite + local API with file storage).
// They use the clearly-labelled demo scenarios so results never depend on live weather.
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', locale: 'en-IN', timezoneId: 'Asia/Kolkata', contextOptions: { reducedMotion: 'reduce' } },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
