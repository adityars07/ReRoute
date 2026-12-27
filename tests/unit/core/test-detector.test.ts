import { describe, expect, it } from "vitest";
import { detectTestCommand } from "../../../src/core/test-detector.js";

describe("test-detector", () => {
  it("recognizes real test commands across ecosystems", () => {
    const valid = [
      "npm test",
      "pnpm run test:unit",
      "npx vitest run tests/auth.test.ts",
      "node --test",
      "bun test",
      "pytest tests/test_login.py",
      "python3 -m unittest discover",
      "go test ./...",
      "cargo test --workspace",
      "bundle exec rspec spec/models",
      "dotnet test",
      "./gradlew test",
      "mvn test",
    ];

    for (const cmd of valid) {
      const res = detectTestCommand(cmd);
      expect(res.isTestCommand, `expected '${cmd}' to be detected as test`).toBe(true);
    }
  });

  it("rejects non-test commands, spoofed exit codes, watch mode, and dry runs", () => {
    const invalid = [
      "",
      "ls -la",
      'echo "npm test passed"',
      "git status",
      "npm test || true",
      "pytest ; exit 0",
      "cargo test ; true",
      "vitest",
      "npx vitest --watch",
      "pytest --collect-only",
      "go test --help",
      "npm test | cat",
      "npm test && echo ok",
    ];

    for (const cmd of invalid) {
      const res = detectTestCommand(cmd);
      expect(res.isTestCommand, `expected '${cmd}' to be rejected (${res.reason})`).toBe(false);
    }
  });

  it("strips leading secret env vars from labels", () => {
    const res = detectTestCommand("API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz1234 npm test");
    expect(res.isTestCommand).toBe(true);
    expect(res.label).not.toContain("sk-proj-");
    expect(res.label).toBe("npm test");
  });

  it("supports custom extraTestPatterns", () => {
    expect(detectTestCommand("my-runner verify", ["^my-runner verify$"]).isTestCommand).toBe(true);
    expect(detectTestCommand("my-runner verify").isTestCommand).toBe(false);
  });
});
