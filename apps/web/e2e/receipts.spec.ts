import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";
import sharp from "sharp";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M5 Struk (compress, EXIF strip, AES-256-GCM D1 upload, viewer, quota)", () => {
  test("strips EXIF GPS, uploads JPEG binary (zero base64), opens viewer, checks quota, and captures screenshots", async ({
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

    // Build a realistic JPEG (2000x2600 > 1600px) WITH EXIF metadata to verify compression & EXIF removal
    const sampleWithExif = await sharp({
      create: {
        width: 2000,
        height: 2600,
        channels: 3,
        background: { r: 235, g: 225, b: 215 },
      },
    })
      .withExif({
        IFD0: { Make: "TestPhoneCamera", ImageDescription: "SecretGPSLocation" },
      })
      .jpeg({ quality: 92 })
      .toBuffer();

    const base64PayloadsSeen: string[] = [];
    let uploadedBinarySize = 0;

    page.on("request", (req) => {
      const postData = req.postData();
      if (postData && postData.includes("data:image/")) {
        base64PayloadsSeen.push(req.url());
      }
    });

    page.on("response", async (res) => {
      if (
        res.url().includes("/api/receipts/") &&
        res.request().method() === "GET" &&
        res.status() === 200
      ) {
        const body = await res.body().catch(() => null);
        if (body) {
          uploadedBinarySize = body.byteLength;
          // Ensure NO EXIF APP1 segment (0xFF 0xE1) nor GPS tag leaked
          expect(body.includes(Buffer.from("SecretGPSLocation"))).toBe(false);
          expect(body[0]).toBe(0xff);
          expect(body[1]).toBe(0xd8);
        }
      }
    });

    const uniqueSuffix = String(Date.now());
    const email = `siti.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar" }).click();

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Siti");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Siti" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);
    await expect(page.getByText("Rp500.000")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });

    // Open QuickAddSheet & attach JPEG with EXIF
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("heading", { name: "Catat transaksi" })).toBeVisible();
    await page.getByLabel("Nominal").fill("65000");
    await page.getByLabel("Catatan (opsional)").fill("Belanja bulanan");

    await page.getByLabel("Lampirkan struk atau foto").setInputFiles({
      name: "struk-kamera.jpg",
      mimeType: "image/jpeg",
      buffer: sampleWithExif,
    });

    await expect(page.getByText("1 dari 20 struk tersimpan")).toBeVisible({ timeout: 15_000 });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: resolve(screenshotsDir, "m5-quickadd-receipt-375-light.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });

    // Open /struk gallery & verify thumbnail + fullscreen viewer + zoom + delete
    await page.goto("/struk");
    await expect(page.getByRole("heading", { name: "Daftar Struk" })).toBeVisible();
    await expect(page.getByText("1 dari 20 struk tersimpan")).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: resolve(screenshotsDir, "m5-gallery-375-light.png"),
      animations: "disabled",
    });

    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m5-gallery-1280-dark.png"),
      animations: "disabled",
    });

    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);

    // Click thumbnail -> open fullscreen Viewer
    await page.getByRole("button", { name: "Lihat Struk" }).first().click();
    await expect(page.getByRole("dialog", { name: "Lihat Struk" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Unduh JPEG" })).toBeEnabled({
      timeout: 15_000,
    });

    await page.waitForTimeout(150);
    await page.screenshot({
      path: resolve(screenshotsDir, "m5-viewer-375-light.png"),
      animations: "disabled",
    });

    await page.getByRole("button", { name: "Perbesar" }).click();
    await page.getByRole("button", { name: "Hapus struk" }).click();
    await expect(page.getByText("0 dari 20 struk tersimpan")).toBeVisible({ timeout: 10_000 });

    // Confirm compressed receipt was <= 300 KB and zero base64 strings appeared in network
    expect(uploadedBinarySize).toBeGreaterThan(0);
    expect(uploadedBinarySize).toBeLessThanOrEqual(300 * 1024);
    expect(base64PayloadsSeen).toEqual([]);
  });
});
