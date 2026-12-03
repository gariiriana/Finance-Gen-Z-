import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M11 Ekspor Laporan e2e (PDF + Receipts, DOCX, XLSX, CSV BOM)", () => {
  test("exports real PDF with binary receipt attachment, DOCX, XLSX, and CSV in browser", async ({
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

    const suffix = String(Date.now()).slice(-6);
    const email = `laras.${suffix}@example.com`;
    const handle = `laras_${suffix}`;
    const password = "PasswordAman123!";

    // 1. Register + Onboard
    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Laras");
    await page.getByLabel("@ID unik (opsional)").fill(handle);
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByRole("button", { name: "3", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByLabel("Tanggal gajian tiap bulan").selectOption("25");
    await page.getByRole("button", { name: "Selesai" }).click();
    await expect(page.getByRole("heading", { name: "Halo, Laras" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);

    // 2. Record a transaction with an uploaded receipt photo
    const pngBytes = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 320;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 240, 320);
        ctx.fillStyle = "#1f1716";
        ctx.fillRect(20, 20, 200, 40);
      }
      const blob = await new Promise<Blob | null>((r) => {
        c.toBlob((b) => {
          r(b);
        }, "image/png");
      });
      if (!blob) return [];
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });

    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("dialog").getByLabel("Nominal", { exact: true }).fill("35000");
    await page.getByRole("dialog").getByLabel("Toko / merchant (opsional)").fill("Kopi Tuku");
    await page.getByRole("dialog").getByLabel("Catatan (opsional)").fill("Es Kopi Susu");
    const fileInput = page.getByRole("dialog").getByLabel("Lampirkan struk atau foto");
    await fileInput.setInputFiles({
      name: "struk-tuku.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBytes),
    });
    await expect(page.getByRole("dialog").getByText("1 dari 20 struk tersimpan")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    // 3. Set Bagi Dana
    await page
      .getByRole("link", { name: "Anggaran", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByLabel("Nominal total dana (Rp)").fill("2000000");
    await page.getByRole("button", { name: "50/30/20", exact: true }).click();
    await page.getByRole("button", { name: "Simpan pembagian" }).click();
    await expect(page.getByText("Pembagian dana tersimpan.")).toBeVisible({ timeout: 10_000 });

    // 4. Open Lainnya -> Ekspor Laporan
    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("link", { name: /Ekspor Laporan/ }).click();
    await expect(page).toHaveURL(/\/ekspor/, { timeout: 10_000 });
    await expect(page.getByText("1 transaksi · 1 foto struk terlampir")).toBeVisible({
      timeout: 10_000,
    });

    // Custom > 12 months range validation
    await page.getByRole("button", { name: "Rentang custom" }).click();
    await page.getByLabel("Dari tanggal").fill("2025-01-01");
    await page.getByLabel("Sampai tanggal").fill("2026-06-01");
    await expect(page.getByText(/Rentang ekspor custom maksimal 12 bulan/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Unduh PDF (.pdf)" })).toBeDisabled();

    // Switch back to Bulan ini
    await page.getByRole("button", { name: "Bulan ini" }).click();
    await expect(page.getByRole("button", { name: "Unduh PDF (.pdf)" })).toBeEnabled();

    // 375px light screenshot
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: resolve(screenshotsDir, "m11-export-375-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    // 1280px dark screenshot
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: resolve(screenshotsDir, "m11-export-1280-dark.png"),
      fullPage: false,
      animations: "disabled",
    });

    // 5. Download all 4 formats & inspect magic headers
    const [pdfDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Unduh PDF (.pdf)" }).click(),
    ]);
    expect(pdfDownload.suggestedFilename()).toMatch(/^Rekap-Keuangan_\d{4}-\d{2}\.pdf$/);
    const pdfPath = await pdfDownload.path();
    expect(pdfPath).toBeTruthy();
    if (pdfPath) {
      const buf = await readFile(pdfPath);
      expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    }

    const [docxDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Unduh Word (.docx)" }).click(),
    ]);
    expect(docxDownload.suggestedFilename()).toMatch(/^Rekap-Keuangan_\d{4}-\d{2}\.docx$/);
    const docxPath = await docxDownload.path();
    if (docxPath) {
      const buf = await readFile(docxPath);
      expect(buf.subarray(0, 2).toString("ascii")).toBe("PK");
    }

    const [xlsxDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Unduh Excel (.xlsx)" }).click(),
    ]);
    expect(xlsxDownload.suggestedFilename()).toMatch(/^Rekap-Keuangan_\d{4}-\d{2}\.xlsx$/);
    const xlsxPath = await xlsxDownload.path();
    if (xlsxPath) {
      const buf = await readFile(xlsxPath);
      expect(buf.subarray(0, 2).toString("ascii")).toBe("PK");
    }

    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Unduh CSV (.csv)" }).click(),
    ]);
    expect(csvDownload.suggestedFilename()).toMatch(/^Rekap-Keuangan_\d{4}-\d{2}\.csv$/);
    const csvPath = await csvDownload.path();
    if (csvPath) {
      const csvText = await readFile(csvPath, "utf8");
      expect(csvText.startsWith("\uFEFF")).toBe(true);
      expect(csvText).toContain("S-001");
      expect(csvText).toContain("Kopi Tuku");
    }
  });
});
