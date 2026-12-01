import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

const VIEWPORTS = [
  { name: "375", width: 375, height: 812 },
  { name: "1280", width: 1280, height: 800 },
] as const;

const THEMES = ["light", "dark"] as const;

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`/dev/ui renders cleanly at ${vp.name}px in ${theme} theme`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          consoleErrors.push(msg.text());
        }
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/dev/ui?theme=${theme}`, { waitUntil: "networkidle" });

      await expect(page.getByRole("heading", { name: "Sistem Desain" })).toBeVisible();
      await expect(page.getByText("Lewat Rp120.000")).toBeVisible();

      const metrics = await page.evaluate(async () => {
        await document.fonts.ready;
        const images = Array.from(document.querySelectorAll("img"));
        const allImagesLoaded = images.every((img) => img.complete && img.naturalWidth > 0);
        const svgs = Array.from(document.querySelectorAll("svg"));
        const overflowX =
          document.documentElement.scrollWidth > document.documentElement.clientWidth;
        const bodyFont = getComputedStyle(document.body).fontFamily;
        const dataTheme = document.documentElement.getAttribute("data-theme");
        return {
          allImagesLoaded,
          overflowX,
          bodyFont,
          dataTheme,
          imageCount: images.length,
          svgCount: svgs.length,
        };
      });

      expect(metrics.imageCount).toBeGreaterThanOrEqual(1);
      expect(metrics.svgCount).toBeGreaterThanOrEqual(1);
      expect(metrics.allImagesLoaded).toBe(true);
      expect(metrics.overflowX).toBe(false);
      expect(metrics.bodyFont).toContain("Plus Jakarta Sans");
      expect(metrics.dataTheme).toBe(theme);
      expect(consoleErrors).toEqual([]);

      await page.screenshot({
        path: resolve(screenshotsDir, `m1-${vp.name}-${theme}.png`),
        fullPage: false,
      });
    });
  }
}
