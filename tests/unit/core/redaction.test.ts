import { describe, expect, it } from "vitest";
import {
  containsForbiddenContentKey,
  extractErrorSignature,
  redactSecrets,
  sanitizeText,
} from "../../../src/core/redaction.js";

describe("redaction", () => {
  it("redacts well-known API key prefixes", () => {
    // Constructed at runtime so secret scanners do not flag synthetic test fixtures.
    const samples = [
      ["sk-ant-api03-", "abcdefghijklmnopqrstuvwxyz012345"].join(""),
      ["sk-proj-", "abcdefghijklmnopqrstuvwxyz0123456789"].join(""),
      ["ghp_", "1234567890abcdefghijklmnopqrstuv"].join(""),
      ["github_pat_", "1234567890abcdefghijklmnopqrstuv"].join(""),
      ["AKIA", "IOSFODNN7EXAMPLE"].join(""),
      ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join(""),
      ["xoxb", "1234567890", "1234567890", "abcdefghijklmnop"].join("-"),
      ["sk", "live", "51H1234567890abcdefghijklmnop"].join("_"),
      ["npm_", "1234567890abcdefghijklmnopqrstuv"].join(""),
      ["hf_", "abcdefghijklmnopqrstuvwxyz12345"].join(""),
    ];
    for (const secret of samples) {
      const result = redactSecrets(`using key ${secret} in test`);
      expect(result).not.toContain(secret);
      expect(result).toContain("[REDACTED]");
    }
  });

  it("redacts PEM private keys", () => {
    const pem = `prefix\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA12345\n-----END RSA PRIVATE KEY-----\nsuffix`;
    const result = redactSecrets(pem);
    expect(result).not.toContain("MIIEowIBAAKCAQEA12345");
    expect(result).toContain("[REDACTED_PRIVATE_KEY]");
    expect(result).toContain("prefix");
    expect(result).toContain("suffix");
  });

  it("redacts JWTs, Bearer headers, URL credentials, and assignments", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
    expect(redactSecrets(`token=${jwt}`)).not.toContain(jwt);
    expect(redactSecrets("Authorization: Bearer supersecretvalue12345")).not.toContain(
      "supersecretvalue12345",
    );
    expect(redactSecrets("postgres://admin:s3cr3tPass@db.internal:5432/app")).not.toContain(
      "s3cr3tPass",
    );
    expect(redactSecrets('DATABASE_URL="postgres://u:p@host/db"')).not.toContain("p@host");
    expect(redactSecrets("cli --api-key mySecretValue99")).not.toContain("mySecretValue99");
  });

  it("preserves git SHAs and normal prose/paths", () => {
    const sha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
    expect(redactSecrets(`commit ${sha}`)).toContain(sha);
    expect(sanitizeText("src/auth/token_refresh.ts failed on timeout", 120)).toBe(
      "src/auth/token_refresh.ts failed on timeout",
    );
  });

  it("bounds length and collapses whitespace", () => {
    const long = "line one\n\nline two   " + "word ".repeat(60);
    const out = sanitizeText(long, 60);
    expect(out.length).toBeLessThanOrEqual(60);
    expect(out).not.toContain("\n");
  });

  it("extracts concise redacted error line", () => {
    const raw = "info starting\nTypeError: Cannot read properties of undefined (reading 'sk-proj-abcdefghijklmnopqrstuvwxyz')\n  at foo.ts:12";
    const sig = extractErrorSignature(raw);
    expect(sig).toContain("TypeError:");
    expect(sig).not.toContain("sk-proj-");
    expect(sig).toContain("[REDACTED]");
  });

  it("is strictly idempotent across repeated redaction passes", () => {
    const once = redactSecrets("failed with token=sk-proj-abcdefghijklmnopqrstuvwxyz1234 and password=hunter2 --api-key xyz987");
    const twice = redactSecrets(once);
    const thrice = redactSecrets(twice);
    expect(twice).toBe(once);
    expect(thrice).toBe(once);
    expect(once).not.toContain("]]");
  });

  it("flags forbidden file-content keys", () => {
    expect(containsForbiddenContentKey("content")).toBe(true);
    expect(containsForbiddenContentKey("new_string")).toBe(true);
    expect(containsForbiddenContentKey("patch")).toBe(true);
    expect(containsForbiddenContentKey("file_path")).toBe(false);
  });
});
