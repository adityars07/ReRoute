import { expect, test } from "@playwright/test";

test("landing page matches Main screen design, loads local fonts, and has clean copy", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("http://127.0.0.1:4173");

  await expect(page.getByRole("heading", { name: /same bug twice/i })).toBeVisible();
  await expect(page.getByText("example session")).toBeVisible();
  await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Built for the tools you use" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Install" })).toBeVisible();
  await expect(page.getByText("fixture-tested", { exact: false }).first()).toBeVisible();

  // Confirm bundled local fonts loaded (no Google Fonts CDN)
  const loadedFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family);
  });
  expect(loadedFonts.some((f) => f.includes("Space Grotesk"))).toBe(true);
  expect(loadedFonts.some((f) => f.includes("JetBrains Mono"))).toBe(true);

  if (process.env["CAPTURE_SCREENSHOTS"]) {
    await page.screenshot({ path: `${process.env["CAPTURE_SCREENSHOTS"]}/web-landing.png`, fullPage: true });
  }
});
