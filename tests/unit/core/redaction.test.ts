import { describe, expect, it } from "vitest";
import {
  containsForbiddenContentKey,
  extractErrorSignature,
  redactSecrets,
  sanitizeText,
} from "@reroute/core";

describe("redaction", () => {
  it("redacts well-known API key prefixes without raw secret literals", () => {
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

  it("redacts PEM private keys, JWTs, Bearer headers, URL credentials, and assignments", () => {
    const pem = `pre\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA12345\n-----END RSA PRIVATE KEY-----\npost`;
    expect(redactSecrets(pem)).toContain("[REDACTED_PRIVATE_KEY]");
    expect(redactSecrets(pem)).not.toContain("MIIEowIBAAKCAQEA12345");
    expect(redactSecrets("Authorization: Bearer supersecretvalue12345")).not.toContain("supersecretvalue12345");
    expect(redactSecrets("postgres://admin:s3cr3tPass@db.internal:5432/app")).not.toContain("s3cr3tPass");
    expect(redactSecrets("cli --api-key mySecretValue99")).not.toContain("mySecretValue99");
  });

  it("is strictly idempotent across repeated redaction passes", () => {
    const once = redactSecrets("token=sk-proj-abcdefghijklmnopqrstuvwxyz1234 password=hunter2 --api-key xyz987");
    expect(redactSecrets(once)).toBe(once);
    expect(redactSecrets(redactSecrets(once))).toBe(once);
    expect(once).not.toContain("]]");
  });

  it("extracts concise redacted error line and flags forbidden content keys", () => {
    const sig = extractErrorSignature("info\nTypeError: boom token=sk-proj-abcdefghijklmnopqrstuvwxyz\n  at a.ts:1");
    expect(sig).toContain("TypeError:");
    expect(sig).not.toContain("sk-proj-");
    expect(sanitizeText("src/auth/token.ts failed", 120)).toBe("src/auth/token.ts failed");
    expect(containsForbiddenContentKey("new_string")).toBe(true);
    expect(containsForbiddenContentKey("file_path")).toBe(false);
  });
});
