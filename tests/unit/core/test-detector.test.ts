import { describe, expect, it } from "vitest";
import { detectTestCommand } from "@reroute/core";

describe("test-detector", () => {
  it("recognizes real test commands across ecosystems", () => {
    for (const cmd of [
      "npm test",
      "pnpm run test:unit",
      "npx vitest run tests/auth.test.ts",
      "node --test",
      "pytest tests/test_login.py",
      "go test ./...",
      "cargo test --workspace",
      "dotnet test",
    ]) {
      expect(detectTestCommand(cmd).isTestCommand, cmd).toBe(true);
    }
  });

  it("rejects spoofed, watch-mode, listing, and non-test commands", () => {
    for (const cmd of [
      "",
      "ls -la",
      'echo "npm test passed"',
      "npm test || true",
      "pytest ; exit 0",
      "vitest",
      "npx vitest --watch",
      "pytest --collect-only",
      "go test --help",
      "npm test && echo ok",
    ]) {
      expect(detectTestCommand(cmd).isTestCommand, cmd).toBe(false);
    }
  });
});
