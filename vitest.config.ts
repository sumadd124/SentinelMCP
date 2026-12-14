import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests share the configured SQLite/Turso ledger database; run files
    // sequentially to avoid lock contention and flaky hook timeouts.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
