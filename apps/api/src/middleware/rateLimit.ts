import type { MiddlewareHandler } from "hono";
import type { RateLimiterBinding } from "../env.js";
import { jsonError, type AppContext } from "../lib/errors.js";

function getClientIp(c: Parameters<MiddlewareHandler<AppContext>>[0]): string {
  return (
    c.req.header("CF-Connecting-IP") ??
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "127.0.0.1"
  );
}

async function checkLimit(
  c: Parameters<MiddlewareHandler<AppContext>>[0],
  limiter: RateLimiterBinding | undefined,
  key: string,
): Promise<Response | null> {
  if (!limiter || typeof limiter.limit !== "function") {
    return null;
  }
  const result = await limiter.limit({ key });
  if (!result.success) {
    c.header("Retry-After", "60");
    return jsonError(
      c,
      429,
      "RATE_LIMITED",
      "Terlalu banyak permintaan. Coba lagi dalam 60 detik.",
    );
  }
  return null;
}

export const rateLimitByIp: MiddlewareHandler<AppContext> = async (c, next) => {
  if (c.env.APP_ENV === "development") {
    await next();
    return;
  }
  const limited = await checkLimit(c, c.env.RL_IP, `ip:${getClientIp(c)}`);
  if (limited) return limited;
  await next();
};

export const rateLimitByUser: MiddlewareHandler<AppContext> = async (c, next) => {
  const uid = c.get("uid");
  if (uid) {
    const limited = await checkLimit(c, c.env.RL_USER, `u:${uid}`);
    if (limited) return limited;
  }
  await next();
};

export const rateLimitHandle: MiddlewareHandler<AppContext> = async (c, next) => {
  const uid = c.get("uid") ?? getClientIp(c);
  const limited = await checkLimit(c, c.env.RL_HANDLE, `h:${uid}`);
  if (limited) return limited;
  await next();
};

export const rateLimitUpload: MiddlewareHandler<AppContext> = async (c, next) => {
  const uid = c.get("uid") ?? getClientIp(c);
  const limited = await checkLimit(c, c.env.RL_UPLOAD, `up:${uid}`);
  if (limited) return limited;
  await next();
};
