import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M4 Rekap & Beranda e2e (F5 + §10.5)", () => {
  test("verifies Beranda summary, Catatan Harian/Mingguan/Bulanan, search/filter, and captures screenshots", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);

    await expect
      .poll(
        async () => {
          try {
            const [apiRes, emuRes] = await Promise.all([
              request.get("http://127.0.0.1:8787/api/health"),
              request.get("http://127.0.0.1:9099/"),
            ]);
            return apiRes.ok() && emuRes.ok();
          } catch {
            return false;
          }
        },
        { timeout: 30_000 },
      )
      .toBe(true);

    const uniqueSuffix = String(Date.now());
    const email = `raka.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    // Register + Onboard with payday 25
    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar" }).click();

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Raka");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByLabel("Nama dompet").fill("BCA");
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByLabel("Tanggal gajian tiap bulan").selectOption("25");
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Raka" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);
    await expect(page.getByText("Rp2.000.000")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });

    // Record 1 expense & 1 income cleanly
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByLabel("Nominal").fill("45000");
    await page.getByLabel("Catatan (opsional)").fill("Kopi susu pagi");
    await page.getByLabel("Toko / merchant (opsional)").fill("Kopi Kenangan");
    await page.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("tab", { name: "Masuk" }).click();
    await page.getByLabel("Nominal").fill("500000");
    await page.getByLabel("Catatan (opsional)").fill("Freelance desain");
    await page.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/BCA 2,5 jt/)).toBeVisible();
    await expect(page.getByText("Hari ini")).toBeVisible();
    await expect(page.getByText("Terakhir")).toBeVisible();

    // Capture Beranda M4 screenshots (375 & 1280, light & dark)
    for (const vp of [
      { name: "375", width: 375, height: 812 },
      { name: "1280", width: 1280, height: 800 },
    ]) {
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.evaluate((t) => {
          document.documentElement.setAttribute("data-theme", t);
        }, theme);
        await page.waitForTimeout(250);
        const overflowX = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(overflowX).toBe(false);
        await page.screenshot({
          path: resolve(screenshotsDir, `m4-home-${vp.name}-${theme}.png`),
          animations: "disabled",
        });
      }
    }

    // Navigate to Catatan
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });
    await page
      .getByRole("link", { name: "Catatan", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("heading", { name: "Catatan transaksi" })).toBeVisible();
    await expect(page.getByText("Pengeluaran per kategori")).toBeVisible();

    // Capture Bulanan screenshots
    for (const vp of [
      { name: "375", width: 375, height: 812 },
      { name: "1280", width: 1280, height: 800 },
    ]) {
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.evaluate((t) => {
          document.documentElement.setAttribute("data-theme", t);
        }, theme);
        await page.waitForTimeout(250);
        await page.screenshot({
          path: resolve(screenshotsDir, `m4-catatan-bulanan-${vp.name}-${theme}.png`),
          animations: "disabled",
        });
      }
    }

    // Switch to Mingguan + capture 375 light
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("tab", { name: "Mingguan" }).click();
    await expect(page.getByText("Pengeluaran 7 hari (Sen–Min)")).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: resolve(screenshotsDir, "m4-catatan-mingguan-375-light.png"),
      animations: "disabled",
    });

    // Test search filter
    await page.getByLabel("Cari transaksi").fill("Kopi Kenangan");
    await expect(page.getByText(/Kopi susu pagi/)).toBeVisible();
    await expect(page.getByText(/Freelance desain/)).not.toBeVisible();
  });
});
