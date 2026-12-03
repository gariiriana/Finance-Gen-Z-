import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";
import sharp from "sharp";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M6 Scan Struk OCR e2e (Consent, Review Form, No Auto-Save, Fallback Notice)", () => {
  test("prompts consent once, fills OCR review draft without auto-saving, shows fallback notice, and saves on Simpan", async ({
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

    const receiptJpeg = await sharp({
      create: {
        width: 800,
        height: 1200,
        channels: 3,
        background: { r: 245, g: 240, b: 235 },
      },
    })
      .jpeg({ quality: 85 })
      .toBuffer();

    await page.route("**/api/ocr", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          provider: "workers-ai",
          result: {
            merchant: "Kopi Kenangan SCBD",
            date: "2026-12-01",
            time: "08:32",
            total: 28000,
            subtotal: 28000,
            tax: null,
            serviceCharge: null,
            discount: null,
            paymentMethod: "QRIS",
            items: [{ name: "Kopi Susu", qty: 1, price: 28000 }],
            suggestedCategory: "Makan & Minum",
            confidence: 0.55,
            provider: "workers-ai",
          },
        }),
      });
    });

    const uniqueSuffix = String(Date.now());
    const email = `tika.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar" }).click();

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Tika");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Tika" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);
    await expect(page.getByText("Rp500.000")).toBeVisible({ timeout: 15_000 });

    // Open QuickAddSheet & click Scan struk -> Consent Dialog opens
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("button", { name: "Scan struk" }).click();
    await expect(page.getByRole("heading", { name: "Izin baca struk otomatis" })).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: resolve(screenshotsDir, "m6-consent-375-light.png"),
      animations: "disabled",
    });

    // Grant consent
    await page.getByRole("button", { name: "Setuju" }).click();
    await expect(page.getByRole("heading", { name: "Izin baca struk otomatis" })).toBeHidden();

    // Feed receipt JPEG into OCR input -> triggers upload + /api/ocr review draft
    await page.getByLabel("Scan struk").setInputFiles({
      name: "struk-kopi.jpg",
      mimeType: "image/jpeg",
      buffer: receiptJpeg,
    });

    await expect(page.getByText("Dibaca mesin cadangan, cek lagi ya")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByText("Tingkat keyakinan nominal rendah. Periksa ulang sebelum menyimpan."),
    ).toBeVisible();
    await expect(page.getByLabel("Nominal")).toHaveValue("28000");
    await expect(page.getByText("1 item terbaca dari struk")).toBeVisible();

    await page.waitForTimeout(150);
    await page.screenshot({
      path: resolve(screenshotsDir, "m6-ocr-review-375-light.png"),
      animations: "disabled",
    });

    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m6-ocr-review-1280-dark.png"),
      animations: "disabled",
    });

    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });

    // Verify OCR result did NOT auto-save before user presses Simpan
    await page.getByRole("button", { name: "Tutup" }).first().click();
    await expect(page.getByText("Rp500.000")).toBeVisible();
    await expect(page.getByText("Belum ada catatan transaksi hari ini.")).toBeVisible();

    // Scan again (consent is NOT asked a second time) and click Simpan
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByLabel("Scan struk").setInputFiles({
      name: "struk-kopi-2.jpg",
      mimeType: "image/jpeg",
      buffer: receiptJpeg,
    });
    await expect(page.getByLabel("Nominal")).toHaveValue("28000", { timeout: 15_000 });
    await page.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await expect(page.getByText("Rp472.000")).toBeVisible();
    await expect(page.getByText(/Kopi Kenangan SCBD/)).toBeVisible();
  });
});
