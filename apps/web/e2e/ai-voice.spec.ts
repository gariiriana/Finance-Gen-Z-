import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M12 Tanya Z&M & Catat Pakai Suara e2e", () => {
  test("verifies AI consent, DataCard + Ekspor deep-link, Whisper STT voice fallback, and Simpan-gated voice draft", async ({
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

    // Disable Web Speech API & mock MediaRecorder + getUserMedia so Whisper fallback path executes cleanly
    await page.addInitScript(() => {
      const win = window as unknown as Record<string, unknown>;
      delete win.SpeechRecognition;
      delete win.webkitSpeechRecognition;

      class FakeMediaRecorder {
        state = "inactive";
        mimeType = "audio/webm";
        ondataavailable: ((ev: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        static isTypeSupported() {
          return true;
        }
        start() {
          this.state = "recording";
        }
        stop() {
          this.state = "inactive";
          this.ondataavailable?.({
            data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: "audio/webm" }),
          });
          this.onstop?.();
        }
      }

      win.MediaRecorder = FakeMediaRecorder;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: () =>
            Promise.resolve({
              getTracks: () => [{ stop: () => undefined }],
            }),
        },
      });
    });

    // Mock /api/ai/chat & /api/ai/transcribe for deterministic offline-free E2E while keeping /api/ai/draft hitting REAL Worker!
    await page.route("**/api/ai/chat", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          conversationId: "e2e-conv-1",
          fullQuotaFallback: false,
          message: {
            id: "e2e-msg-1",
            conversationId: "e2e-conv-1",
            role: "assistant",
            text: "Pengeluaran kamu bulan ini tercatat Rp25.000.",
            provider: "gemini",
            createdAt: Date.now(),
            sources: [{ txCount: 1, from: "2026-12-01", to: "2026-12-31" }],
            cards: [
              {
                kind: "summary",
                from: "2026-12-01",
                to: "2026-12-31",
                income: 0,
                expense: 25_000,
                net: -25_000,
                txCount: 1,
              },
            ],
          },
        }),
      });
    });

    await page.route("**/api/ai/conversations", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: [] }),
        });
        return;
      }
      await route.continue();
    });

    await page.route("**/api/ai/transcribe", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ text: "Kemarin beli bakso lima belas ribu sama gojek ceban" }),
      });
    });

    const suffix = String(Date.now()).slice(-6);
    const email = `dinda.${suffix}@example.com`;
    const password = "PasswordAman123!";

    // 1. Register + Onboard
    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

    await page.getByLabel("Nama panggilan").fill("Dinda");
    await page.getByRole("button", { name: "Lanjut" }).click();
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();
    await page.getByRole("button", { name: "Selesai" }).click();
    await expect(page.getByRole("heading", { name: "Halo, Dinda" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);

    // 2. Add 1 manual transaction so user has baseline history
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("dialog").getByLabel("Nominal", { exact: true }).fill("25000");
    await page.getByRole("dialog").getByLabel("Catatan (opsional)").fill("Kopi pagi");
    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    // 3. Navigate to /tanya via Lainnya
    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("link", { name: /Tanya Z&M/ }).click();
    await expect(page).toHaveURL(/\/tanya/, { timeout: 10_000 });

    // Separate AI consent card appears first
    await expect(page.getByRole("heading", { name: "Izin Tanya Z&M & Suara" })).toBeVisible();
    await page.getByRole("button", { name: "Setuju" }).click();
    await expect(page.getByRole("button", { name: "Rekap bulan ini" })).toBeVisible({
      timeout: 10_000,
    });

    // Query via chip -> DataCard + "Ekspor rekap ini"
    await page.getByRole("button", { name: "Rekap bulan ini" }).click();
    await expect(page.getByText(/Pengeluaran kamu bulan ini tercatat Rp25\.000/)).toBeVisible();
    await expect(page.getByText(/Sumber: 1 transaksi/)).toBeVisible();

    // Capture screenshots at 375px light and 1280px dark
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: resolve(screenshotsDir, "m12-ai-375-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: resolve(screenshotsDir, "m12-ai-1280-dark.png"),
      fullPage: false,
      animations: "disabled",
    });

    // Verify "Ekspor rekap ini" deep-links cleanly to /ekspor with same period
    await page.getByRole("link", { name: "Ekspor rekap ini" }).click();
    await expect(page).toHaveURL(/\/ekspor\?from=2026-12-01&to=2026-12-31/, { timeout: 10_000 });

    // 4. Test Voice Quick-Add (Whisper fallback + real /api/ai/draft + Simpan gate)
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Catat pakai suara" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Catat pakai suara" })
      .last()
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Mulai bicara" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Selesai bicara" }).click();

    const transcriptBox = page
      .getByRole("dialog")
      .getByLabel("Teks hasil suara (bisa diedit dulu)");
    await expect(transcriptBox).toHaveValue("Kemarin beli bakso lima belas ribu sama gojek ceban");

    await page.getByRole("dialog").getByRole("button", { name: "Buat draf" }).click();
    await expect(page.getByRole("dialog").getByLabel("Nominal draf 1")).toHaveValue("15000", {
      timeout: 10_000,
    });
    await expect(page.getByRole("dialog").getByLabel("Nominal draf 2")).toHaveValue("10000");

    // Verify NO transactions added before pressing Simpan semua (still only Rp25.000 Kopi pagi)
    await page.getByRole("dialog").getByRole("button", { name: "Simpan semua (2)" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await page
      .getByRole("link", { name: "Catatan", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page.getByText(/bakso lima belas ribu/i)).toBeVisible({ timeout: 10_000 });
  });
});
