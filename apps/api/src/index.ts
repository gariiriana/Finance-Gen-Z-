import { APP_NAME } from "@fgzm/shared";
import { Hono } from "hono";
import type { JSONWebKeySet } from "jose";
import { jsonError, type AppContext } from "./lib/errors.js";
import { createAuthMiddleware } from "./middleware/auth.js";
import { rateLimitByIp, rateLimitByUser } from "./middleware/rateLimit.js";
import {
  apiSecurityHeaders,
  applyHtmlSecurityHeaders,
  bodyLimitMiddleware,
  isHttpsRequest,
} from "./middleware/security.js";
import { handleRoutes } from "./routes/handles.js";
import { accountRoutes } from "./routes/account.js";
import { avatarRoutes } from "./routes/avatars.js";
import { createAiRoutes } from "./routes/ai.js";
import { meRoutes } from "./routes/me.js";
import { createOcrRoutes } from "./routes/ocr.js";
import { partnerRoutes } from "./routes/partner.js";
import { receiptRoutes } from "./routes/receipts.js";
import { syncRoutes } from "./routes/sync.js";
import { transactionRoutes } from "./routes/transactions.js";
import { runDailyMediaCleanup, runHourlyRecurringJob } from "./services/cron.js";
import type { AiFetchFn } from "./services/aiChat.js";
import type { OcrFetchFn } from "./services/ocr.js";
import type { ApiEnv } from "./env.js";

export function createApp(options?: {
  jwksOverride?: JSONWebKeySet;
  ocrFetchOverride?: OcrFetchFn;
  aiFetchOverride?: AiFetchFn;
}) {
  const app = new Hono<AppContext>();

  app.use("/api/*", apiSecurityHeaders);
  app.use("/api/*", rateLimitByIp);
  app.use("/api/*", bodyLimitMiddleware);

  app.get("/api/health", async (c) => {
    await c.env.CORE.prepare("SELECT 1").first();
    return c.json({
      ok: true,
      app: APP_NAME,
      env: c.env.APP_ENV,
      db: "ok",
    });
  });

  const authMiddleware = createAuthMiddleware(options);
  app.use("/api/me/*", authMiddleware, rateLimitByUser);
  app.use("/api/me", authMiddleware, rateLimitByUser);
  app.use("/api/account", authMiddleware, rateLimitByUser);
  app.use("/api/avatars/*", authMiddleware, rateLimitByUser);
  app.use("/api/handles/*", authMiddleware, rateLimitByUser);
  app.use("/api/sync/*", authMiddleware, rateLimitByUser);
  app.use("/api/transactions", authMiddleware, rateLimitByUser);
  app.use("/api/transactions/*", authMiddleware, rateLimitByUser);
  app.use("/api/receipts", authMiddleware, rateLimitByUser);
  app.use("/api/receipts/*", authMiddleware, rateLimitByUser);
  app.use("/api/ocr", authMiddleware, rateLimitByUser);
  app.use("/api/ai/*", authMiddleware, rateLimitByUser);
  app.use("/api/partner", authMiddleware, rateLimitByUser);
  app.use("/api/partner/*", authMiddleware, rateLimitByUser);

  app.route("/api/me", meRoutes);
  app.route("/api/account", accountRoutes);
  app.route("/api/avatars", avatarRoutes);
  app.route("/api/handles", handleRoutes);
  app.route("/api/sync", syncRoutes);
  app.route("/api/transactions", transactionRoutes);
  app.route("/api/receipts", receiptRoutes);
  app.route("/api/partner", partnerRoutes);
  app.route(
    "/api/ocr",
    createOcrRoutes(
      options?.ocrFetchOverride ? { fetchOverride: options.ocrFetchOverride } : undefined,
    ),
  );
  app.route(
    "/api/ai",
    createAiRoutes(
      options?.aiFetchOverride ? { fetchOverride: options.aiFetchOverride } : undefined,
    ),
  );

  app.all("/__/auth/*", async (c) => {
    const incomingUrl = new URL(c.req.url);
    const targetUrl = `https://${c.env.FIREBASE_PROJECT_ID}.firebaseapp.com${incomingUrl.pathname}${incomingUrl.search}`;

    const headers = new Headers(c.req.raw.headers);
    headers.delete("host");
    headers.delete("cookie");

    const init: RequestInit = {
      method: c.req.method,
      headers,
      redirect: "manual",
    };

    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      init.body = await c.req.arrayBuffer();
    }

    const upstream = await fetch(targetUrl, init);
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers,
    });
  });

  app.notFound(async (c) => {
    if (c.req.path.startsWith("/api/")) {
      return jsonError(c, 404, "NOT_FOUND", "Endpoint tidak ditemukan.");
    }
    const assetRes = await c.env.ASSETS.fetch(c.req.raw);
    return applyHtmlSecurityHeaders(assetRes, c.env, {
      isHttps: isHttpsRequest(c.req.url, c.req.header("x-forwarded-proto")),
    });
  });

  return app;
}

export const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: ApiEnv) {
    if (controller.cron === "30 18 * * *") {
      const cleanup = await runDailyMediaCleanup(env);
      console.log(
        JSON.stringify({
          level: "info",
          event: "daily_media_cleanup",
          ...cleanup,
          scheduledTime: controller.scheduledTime,
        }),
      );
      return;
    }

    if (controller.cron === "5 * * * *") {
      const recurringSummary = await runHourlyRecurringJob(env);
      console.log(
        JSON.stringify({
          level: "info",
          event: "hourly_recurring_job",
          ...recurringSummary,
          scheduledTime: controller.scheduledTime,
        }),
      );
      return;
    }

    console.log(
      JSON.stringify({
        level: "info",
        event: "cron_tick",
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      }),
    );
  },
};
