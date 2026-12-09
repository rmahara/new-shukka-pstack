import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/e2e/**'],
    // 層の規則のテストは ESLint を起動するので、並列で走ると 5 秒を超えることがある
    testTimeout: 30_000,
  },
});
