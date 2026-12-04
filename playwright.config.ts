import { defineConfig, devices } from '@playwright/test';

// Browser smoke tests. Playwright starts the dev server itself so server and
// browser share one process tree; see Launchpad's browser-testing recipe.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts', // unit tests are *.test.ts and run under Vitest
  // A browser's first PDF compiles pdf.js from cold: measured 5.5 s with two
  // workers (3 s warm), past the 5 s default, so early import tests failed.
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://localhost:4173' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run dev -- --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
    },
    {
      // The demo site: the same app built with VITE_DEMO=1 (lib/sites.ts).
      command: 'npm run dev -- --port 4175 --strictPort',
      env: { VITE_DEMO: '1' },
      url: 'http://localhost:4175',
      reuseExistingServer: !process.env.CI,
    },
    {
      // The front page (site/), served as source: no config file there, so
      // none of the app's plugins apply (scripts/sites.ts builds it the same).
      command: 'npx vite site --port 4176 --strictPort',
      url: 'http://localhost:4176',
      reuseExistingServer: !process.env.CI,
    },
    {
      // The production build, for what only exists there (the CSP). Never
      // reused: a stale build would test old code.
      command: 'npm run build && npx vite preview --port 4174 --strictPort',
      url: 'http://localhost:4174',
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
