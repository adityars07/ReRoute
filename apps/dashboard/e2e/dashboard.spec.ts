import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

const CLI_BIN = path.resolve("packages/cli/dist/index.js");

test("dashboard matches screens, keeps sidebar footer visible, loads local fonts, and uses real data", async ({ page }) => {
  const customUrl = process.env["REROUTE_DASHBOARD_URL"];
  let tmpHome: string | null = null;
  let serverProc: ReturnType<typeof spawn> | null = null;
  let url = customUrl ?? "";

  if (!url) {
    tmpHome = mkdtempSync(path.join(os.tmpdir(), "reroute-pw-dash-"));
    const env = { ...process.env, REROUTE_HOME: tmpHome };

    const save = spawnSync(
      process.execPath,
      [
        CLI_BIN,
        "save",
        "--title",
        "Fix failing auth test",
        "--problem",
        "Session expiry check failed on clock skew",
        "--error",
        "AssertionError: expected 200 to equal 401",
        "--test",
        "npm test -- auth",
        "--file",
        "src/auth/session.ts",
        "--step",
        "Adjust clock skew tolerance",
      ],
      { env, encoding: "utf8" },
    );
    expect(save.status).toBe(0);

    serverProc = spawn(process.execPath, [CLI_BIN, "dashboard", "--port", "0"], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    url = await new Promise<string>((resolve, reject) => {
      let buf = "";
      let errBuf = "";
      const timer = setTimeout(() => reject(new Error(`Dashboard timeout: ${errBuf || buf}`)), 10000);
      serverProc?.stdout?.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        const match = /http:\/\/127\.0\.0\.1:\d+/.exec(buf);
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      });
      serverProc?.stderr?.on("data", (chunk: Buffer) => {
        errBuf += chunk.toString("utf8");
      });
      serverProc?.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      serverProc?.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Dashboard exited early (${String(code)}): ${errBuf || buf}`));
      });
    });
  }

  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Saved Routes" })).toBeVisible();

    // Verify local bundled fonts loaded under strict CSP
    const loadedFonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family);
    });
    expect(loadedFonts.some((f) => f.includes("Space Grotesk"))).toBe(true);
    expect(loadedFonts.some((f) => f.includes("JetBrains Mono"))).toBe(true);

    // Verify sidebar footer is NOT cut off at bottom
    const footer = page.getByText("No account · No telemetry");
    await expect(footer).toBeVisible();
    const footerBox = await footer.boundingBox();
    expect(footerBox).not.toBeNull();
    expect((footerBox?.y ?? 9999) + (footerBox?.height ?? 0)).toBeLessThanOrEqual(800);

    const shotDir = process.env["CAPTURE_SCREENSHOTS"];
    if (!customUrl) {
      await expect(page.getByText("Fix failing auth test")).toBeVisible();
      if (shotDir) await page.screenshot({ path: `${shotDir}/dash-routes.png` });
      await page.getByText("Fix failing auth test").click();
      await expect(page.getByRole("heading", { name: "Steps" })).toBeVisible();
      await expect(page.getByText("src/auth/session.ts", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Copy steps" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Forget route" })).toBeVisible();
      if (shotDir) await page.screenshot({ path: `${shotDir}/dash-route-detail.png` });
      await page.getByRole("button", { name: "Back to routes" }).click();
    } else if (shotDir) {
      await page.screenshot({ path: `${shotDir}/dash-routes.png` });
    }

    await page.getByRole("button", { name: "AGENTS", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Agents" })).toBeVisible();
    await expect(page.getByText("Claude Code")).toBeVisible();
    await expect(page.getByText("MCP clients")).toBeVisible();
    if (shotDir) await page.screenshot({ path: `${shotDir}/dash-agents.png` });

    await page.getByRole("button", { name: "SETTINGS", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByText("Match threshold")).toBeVisible();
    await expect(page.getByText("Redact secrets")).toBeVisible();
    await expect(page.getByText("Local embeddings")).toBeVisible();
    await expect(page.getByText("Data folder")).toBeVisible();
    if (shotDir) await page.screenshot({ path: `${shotDir}/dash-settings.png` });

    await page.getByRole("button", { name: "DOCS", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible();
    if (shotDir) await page.screenshot({ path: `${shotDir}/dash-docs.png` });
  } finally {
    if (serverProc) {
      serverProc.kill();
      await new Promise<void>((resolve) => {
        serverProc?.once("close", () => resolve());
        setTimeout(resolve, 1000);
      });
    }
    if (tmpHome) {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  }
});
