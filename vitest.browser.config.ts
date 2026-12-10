import { defineConfig } from 'vitest/config';

// ブラウザーの動作テスト (npm run test:browser)。npm run check の vitest (vitest.config.ts) には入れない。
export default defineConfig({
  test: {
    include: ['test/browser/**/*.browser.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
