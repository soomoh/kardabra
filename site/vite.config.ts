// Only for serving the front page in development (`npx vite site`, used by
// the browser tests): its own dependency cache, so it can't disturb the
// app's dev server, which shares node_modules/.vite otherwise. The real
// build (scripts/sites.ts) passes configFile: false and never reads this.
import { defineConfig } from 'vite';

export default defineConfig({ cacheDir: '../node_modules/.vite-site' });
