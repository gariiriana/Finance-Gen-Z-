import { APP_NAME } from "@fgzm/shared";
import { Hono } from "hono";
import type { ApiEnv } from "./env.js";

export type AppContext = {
  Bindings: ApiEnv;
};

export const app = new Hono<AppContext>();

app.use("/api/*", async (c, next) => {
  const requestId = c.req.header("X-Request-Id") ?? crypto.randomUUID();
  await next();
  c.header("X-Request-Id", requestId);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  if (!c.res.headers.has("Cache-Control")) {
    c.header("Cache-Control", "no-store");
  }
});

app.get("/api/health", async (c) => {
  await c.env.CORE.prepare("SELECT 1").first();
  return c.json({
    ok: true,
    app: APP_NAME,
    env: c.env.APP_ENV,
    db: "ok",
  });
});

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "Endpoint tidak ditemukan.",
        },
      },
      404,
    );
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

export default {
  fetch: app.fetch,
  scheduled(controller: ScheduledController) {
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
