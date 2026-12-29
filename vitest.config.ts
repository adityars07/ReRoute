import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@reroute/core": path.resolve(import.meta.dirname, "packages/core/src/index.ts"),
      "@reroute/adapters": path.resolve(import.meta.dirname, "packages/adapters/src/index.ts"),
      "@reroute/mcp": path.resolve(import.meta.dirname, "packages/mcp/src/index.ts"),
      "@reroute/dashboard/server": path.resolve(import.meta.dirname, "apps/dashboard/src/server/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 15000,
    hookTimeout: 15000,
    globals: false,
  },
});
