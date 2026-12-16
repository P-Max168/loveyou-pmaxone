import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // Refuse real network in every test file. See test/qa/no-net.setup.ts.
    setupFiles: ["test/qa/no-net.setup.ts"],
  },
});
