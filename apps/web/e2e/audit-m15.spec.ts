import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");
const distDir = resolve(import.meta.dirname, "../dist");

test.describe("M15 Audit Fixes: Production CSP Tesseract, /dev/ui Gate, & UI Polish", () => {
  test("excludes /dev/ui from production dist bundle and blocks it on production worker", async ({
    page,
    request,
  }) => {
    expect(existsSync(resolve(distDir, "index.html"))).toBe(true);
    const assetDir = resolve(distDir, "assets");
    const jsFiles = readdirSync(assetDir).filter((f) => f.endsWith(".js"));
    expect(jsFiles.length).toBeGreaterThan(0);

    for (const file of jsFiles) {
      const content = readFileSync(resolve(assetDir, file), "utf8");
      expect(content, `${file} must not ship DevUiPage route`).not.toContain(
        "Komponen primitif dan palet tema Finance Gen Z&M",
      );
    }

    await expect
      .poll(
        async () => {
          try {
            const res = await request.get("http://127.0.0.1:8787/api/health");
            return res.ok();
          } catch {
            return false;
          }
        },
        { timeout: 30_000 },
      )
      .toBe(true);

    const htmlRes = await page.goto("http://127.0.0.1:8787/dev/ui");
    expect(htmlRes?.status()).toBe(200);
    const csp = htmlRes?.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    await expect(page.getByRole("heading", { name: "Desain Sistem" })).toHaveCount(0);
  });

  test("runs self-hosted Tesseract OCR under production CSP while blocking all third-party origins, plus captures M15 UI polish screenshots", async ({
    page,
    request,
  }) => {
    test.setTimeout(150_000);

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

    const externalAttempts: string[] = [];
    const selfTesseractRequests: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      window.addEventListener("securitypolicyviolation", (ev) => {
        const list = (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [];
        list.push(
          `${ev.violatedDirective}:${ev.blockedURI}@${ev.sourceFile}:${String(ev.lineNumber)}`,
        );
        (window as unknown as { __cspViolations?: string[] }).__cspViolations = list;
      });
    });

    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith("data:") || url.startsWith("blob:")) {
        await route.continue();
        return;
      }
      const parsed = new URL(url);
      if (parsed.origin === "http://127.0.0.1:8787") {
        if (parsed.pathname.startsWith("/tesseract/")) {
          selfTesseractRequests.push(parsed.pathname);
        }
        await route.continue();
        return;
      }
      // Firebase Auth emulator is the local auth service for CI/E2E
      if (parsed.origin === "http://127.0.0.1:9099") {
        await route.continue();
        return;
      }
      externalAttempts.push(url);
      await route.abort("blockedbyclient");
    });

    // Force client Tesseract fallback on OCR upload
    await page.route("http://127.0.0.1:8787/api/ocr", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          provider: "none",
          result: null,
          reason: "FALLBACK_CLIENT",
        }),
      });
    });

    // Crisp synthetic receipt image rendered via SVG -> JPEG
    const receiptSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="900" height="700">
        <rect width="900" height="700" fill="#ffffff"/>
        <text x="80" y="140" font-family="Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="bold" fill="#111111">WARUNG KOPI</text>
        <text x="80" y="230" font-family="Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="36" fill="#111111">Kopi Susu 1x   Rp 25.000</text>
        <text x="80" y="300" font-family="Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="36" fill="#111111">Roti Bakar 1x  Rp 20.000</text>
        <text x="80" y="400" font-family="Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="bold" fill="#111111">TOTAL          Rp 45.000</text>
        <text x="80" y="480" font-family="Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="34" fill="#111111">TUNAI          Rp 50.000</text>
      </svg>
    `;
    const receiptJpeg = await sharp(Buffer.from(receiptSvg)).jpeg({ quality: 92 }).toBuffer();

    const uniqueSuffix = String(Date.now());
    const email = `audit.m15.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    const entryRes = await page.goto("http://127.0.0.1:8787/daftar");
    expect(entryRes?.headers()["content-security-policy"] ?? "").toContain("default-src 'self'");

    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar" }).click();

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Rafi");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Rafi" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);

    // Header must NOT contain a logout button on Beranda ("Keluar" disambiguation)
    await expect(page.getByRole("banner").getByRole("button")).toHaveCount(0);

    // QuickAddSheet at 375px light: verify no double amount box, clean "Lampirkan foto" fit, & run self-hosted Tesseract
    await page.setViewportSize({ width: 375, height: 812 });
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("heading", { name: "Catat transaksi" })).toBeVisible();
    await expect(page.getByRole("dialog").getByLabel("Nominal", { exact: true })).toBeHidden();
    await expect(page.getByRole("button", { name: "Lampirkan foto" })).toBeVisible();

    const attachBox = await page.getByRole("button", { name: "Lampirkan foto" }).boundingBox();
    expect(attachBox).not.toBeNull();
    if (attachBox) {
      expect(attachBox.x + attachBox.width).toBeLessThanOrEqual(375);
    }

    await page.screenshot({
      path: resolve(screenshotsDir, "m15-quickadd-375-light.png"),
      animations: "disabled",
    });

    // Trigger Scan struk -> Consent -> Tesseract client OCR under production CSP
    await page.getByRole("button", { name: "Scan struk" }).click();
    await expect(page.getByRole("heading", { name: "Izin baca struk otomatis" })).toBeVisible();
    await page.getByRole("button", { name: "Setuju" }).click();

    await page.evaluate(() => {
      (window as unknown as { __cspOcrViolations: string[] }).__cspOcrViolations = [];
      window.addEventListener("securitypolicyviolation", (ev) => {
        const list = (window as unknown as { __cspOcrViolations?: string[] }).__cspOcrViolations;
        list?.push(
          `${ev.violatedDirective}:${ev.blockedURI}@${ev.sourceFile}:${String(ev.lineNumber)}`,
        );
      });
    });

    await page.getByLabel("Scan struk").setInputFiles({
      name: "struk-audit.jpg",
      mimeType: "image/jpeg",
      buffer: receiptJpeg,
    });

    await expect(page.getByText("Dibaca mesin cadangan, cek lagi ya")).toBeVisible({
      timeout: 60_000,
    });
    const ocrCspViolations = await page.evaluate(
      () => (window as unknown as { __cspOcrViolations?: string[] }).__cspOcrViolations ?? [],
    );
    expect(ocrCspViolations).toEqual([]);

    // Switch to 1280px so desktop input is visible and check extracted total 45000
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByRole("dialog").getByLabel("Nominal", { exact: true })).toHaveValue(
      "45000",
    );

    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    // Capture 375px light Beranda with two-row period summary
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: resolve(screenshotsDir, "m15-home-375-light.png"),
      animations: "disabled",
    });

    // Capture 1280px dark Beranda + QuickAddSheet
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("http://127.0.0.1:8787/?theme=dark");
    await expect(page.getByRole("heading", { name: "Halo, Rafi" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("link", { name: "Desain Sistem" })).toHaveCount(0);
    await page.screenshot({
      path: resolve(screenshotsDir, "m15-home-1280-dark.png"),
      animations: "disabled",
    });

    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("heading", { name: "Catat transaksi" })).toBeVisible();
    await page.screenshot({
      path: resolve(screenshotsDir, "m15-quickadd-1280-dark.png"),
      animations: "disabled",
    });

    const recordedViolations = await page.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
    );
    // Ignore Zod v4's startup try/catch `allowsEval` probe (`Function('')`); zero font-src/worker-src/connect-src/OCR violations allowed
    cspViolations.push(...recordedViolations.filter((v) => !v.startsWith("script-src:eval@")));

    expect(externalAttempts).toEqual([]);
    expect(cspViolations).toEqual([]);
    expect(selfTesseractRequests).toContain("/tesseract/worker.min.js");
    expect(selfTesseractRequests).toContain("/tesseract/ind.traineddata.gz");
    expect(selfTesseractRequests).toContain("/tesseract/eng.traineddata.gz");
    expect(selfTesseractRequests.some((p) => p.includes("tesseract-core"))).toBe(true);
  });
});
