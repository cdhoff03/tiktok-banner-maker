import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  globalSetup: './tests/fixtures.js',
  timeout: 180_000,
  workers: 2,
  use: { channel: 'chrome', baseURL: 'http://127.0.0.1:8765', viewport: { width: 390, height: 844 } },
  webServer: { command: 'python3 -m http.server 8765 --bind 127.0.0.1', url: 'http://127.0.0.1:8765', reuseExistingServer: true },
})
