import type { MiddlewareHandler } from "hono";
import type { ApiEnv } from "../env.js";
import { jsonError, type AppContext } from "../lib/errors.js";

const MAX_JSON_BODY_BYTES = 256 * 1024;
const MAX_MULTIPART_BODY_BYTES = 1024 * 1024;

export function isHttpsRequest(url: string, forwardedProto?: string | null): boolean {
  return (
    url.startsWith("https://") || forwardedProto?.split(",")[0]?.trim().toLowerCase() === "https"
  );
}

export const apiSecurityHeaders: MiddlewareHandler<AppContext> = async (c, next) => {
  const requestId = c.req.header("X-Request-Id") ?? crypto.randomUUID();
  c.set("requestId", requestId);
  await next();
  c.header("X-Request-Id", requestId);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  if (!c.res.headers.has("Cache-Control")) {
    c.header("Cache-Control", "no-store");
  }
  if (isHttpsRequest(c.req.url, c.req.header("x-forwarded-proto"))) {
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
};

export const bodyLimitMiddleware: MiddlewareHandler<AppContext> = async (c, next) => {
  const method = c.req.method;
  if (method === "GET" || method === "HEAD" || method === "DELETE") {
    await next();
    return;
  }

  const contentType = c.req.header("Content-Type") ?? "";
  const limit = contentType.includes("multipart/form-data")
    ? MAX_MULTIPART_BODY_BYTES
    : MAX_JSON_BODY_BYTES;

  const contentLength = c.req.header("Content-Length");
  if (contentLength) {
    const parsed = Number.parseInt(contentLength, 10);
    if (Number.isFinite(parsed) && parsed > limit) {
      return jsonError(c, 413, "PAYLOAD_TOO_LARGE", "Ukuran permintaan melebihi batas.");
    }
  }

  await next();
};

export function buildCspHeader(env: ApiEnv): string {
  const connectSources = ["'self'", "https://*.googleapis.com", "https://cloudflareinsights.com"];
  if (env.APP_ENV !== "production" && env.FIREBASE_AUTH_EMULATOR_HOST) {
    connectSources.push(`http://${env.FIREBASE_AUTH_EMULATOR_HOST}`);
  }

  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' https://apis.google.com https://static.cloudflareinsights.com",
    `connect-src ${connectSources.join(" ")}`,
    "img-src 'self' blob: https://*.googleusercontent.com",
    `frame-src 'self' https://${env.FIREBASE_PROJECT_ID}.firebaseapp.com https://accounts.google.com https://appleid.apple.com`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function applyHtmlSecurityHeaders(
  res: Response,
  env: ApiEnv,
  options?: { isHttps?: boolean },
): Response {
  const contentType = res.headers.get("Content-Type") ?? "";
  const isHtml = contentType.includes("text/html");
  if (!isHtml && !options?.isHttps) {
    return res;
  }

  const headers = new Headers(res.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  if (isHtml) {
    headers.set("Content-Security-Policy", buildCspHeader(env));
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("Permissions-Policy", "camera=(self), geolocation=(), microphone=(self)");
  }
  if (options?.isHttps) {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}
