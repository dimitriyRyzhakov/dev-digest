import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      // Contracts are single-sourced in the server's vendored shared (see tsconfig paths).
      '@devdigest/shared': path.resolve(__dirname, '../server/src/vendor/shared'),
      // Contracts import 'zod' from server/src; pin it to THIS package's copy so
      // there is one zod instance (same reason as the tsconfig `zod` path).
      zod: path.resolve(__dirname, 'node_modules/zod'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
