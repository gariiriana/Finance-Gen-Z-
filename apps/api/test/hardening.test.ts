import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";

const baseEnv = env as unknown as ApiEnv;

interface ExplainRow {
  id: number;
  parent: number;
  notused: number;
  detail: string;
}

async function explainDetails(db: D1Database, sql: string, params: unknown[]): Promise<string> {
  const result = await db
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .bind(...params)
    .all<ExplainRow>();
  return result.results.map((r) => r.detail).join(" | ");
}

describe("M14 Hardening: EXPLAIN QUERY PLAN, Security Headers & Auth Guards", () => {
  it("uses indexes or primary keys for every hot query across CORE, DATA_0, and MEDIA_0 (no full table scan)", async () => {
    const coreQueries: Array<{ name: string; sql: string; params: unknown[] }> = [
      {
        name: "users by handle",
        sql: "SELECT id FROM users WHERE handle = ?",
        params: ["budi12"],
      },
      {
        name: "partner_invites pending for recipient",
        sql: "SELECT id FROM partner_invites WHERE to_user = ? AND status = 'pending'",
        params: ["uid-1"],
      },
      {
        name: "partner_invites by sender",
        sql: "SELECT id FROM partner_invites WHERE from_user = ? AND status = 'pending'",
        params: ["uid-1"],
      },
      {
        name: "partner_events recent",
        sql: "SELECT id FROM partner_events WHERE user_id = ? ORDER BY at DESC LIMIT 20",
        params: ["uid-1"],
      },
    ];

    for (const q of coreQueries) {
      const plan = await explainDetails(baseEnv.CORE, q.sql, q.params);
      expect(plan, `CORE query "${q.name}" should use SEARCH/index: ${plan}`).toMatch(
        /SEARCH|USING (?:COVERING )?INDEX|PRIMARY KEY/,
      );
      expect(plan, `CORE query "${q.name}" must not do a bare table SCAN`).not.toMatch(
        /^SCAN (?!.*INDEX)/,
      );
    }

    const dataQueries: Array<{ name: string; sql: string; params: unknown[] }> = [
      {
        name: "wallets sync pull",
        sql: "SELECT id FROM wallets WHERE user_id = ? AND updated_seq > ? ORDER BY updated_seq ASC",
        params: ["uid-1", 0],
      },
      {
        name: "categories sync pull",
        sql: "SELECT id FROM categories WHERE user_id = ? AND updated_seq > ? ORDER BY updated_seq ASC",
        params: ["uid-1", 0],
      },
      {
        name: "transactions sync pull",
        sql: "SELECT id FROM transactions WHERE user_id = ? AND updated_seq > ? ORDER BY updated_seq ASC LIMIT 500",
        params: ["uid-1", 0],
      },
      {
        name: "transactions date range",
        sql: "SELECT id FROM transactions WHERE user_id = ? AND local_date BETWEEN ? AND ?",
        params: ["uid-1", "2026-01-01", "2026-01-31"],
      },
      {
        name: "summaries by user and month",
        sql: "SELECT tx_count FROM summaries WHERE user_id = ? AND month = ?",
        params: ["uid-1", "2026-01"],
      },
      {
        name: "budgets sync pull",
        sql: "SELECT period FROM budgets WHERE user_id = ? AND updated_seq > ?",
        params: ["uid-1", 0],
      },
      {
        name: "goals sync pull",
        sql: "SELECT id FROM goals WHERE user_id = ? AND updated_seq > ?",
        params: ["uid-1", 0],
      },
      {
        name: "recurring due schedule",
        sql: "SELECT id FROM recurring WHERE active = 1 AND next_run_date <= ?",
        params: ["2026-01-31"],
      },
      {
        name: "receipts_index expiry cleanup",
        sql: "SELECT id FROM receipts_index WHERE expires_at <= ?",
        params: [Date.now()],
      },
      {
        name: "ai_conversations list by user",
        sql: "SELECT id FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC",
        params: ["uid-1"],
      },
      {
        name: "ai_messages by conversation",
        sql: "SELECT id FROM ai_messages WHERE conversation_id = ? ORDER BY created_at ASC",
        params: ["conv-1"],
      },
    ];

    for (const q of dataQueries) {
      const plan = await explainDetails(baseEnv.DATA_0, q.sql, q.params);
      expect(plan, `DATA_0 query "${q.name}" should use SEARCH/index: ${plan}`).toMatch(
        /SEARCH|USING (?:COVERING )?INDEX|PRIMARY KEY/,
      );
      expect(plan, `DATA_0 query "${q.name}" must not do a bare table SCAN`).not.toMatch(
        /^SCAN (?!.*INDEX)/,
      );
    }

    const mediaPlan = await explainDetails(
      baseEnv.MEDIA_0,
      "SELECT id FROM receipt_blobs WHERE user_id = ?",
      ["uid-1"],
    );
    expect(mediaPlan).toMatch(/SEARCH|USING (?:COVERING )?INDEX|PRIMARY KEY/);
  });

  it("emits baseline security headers on /api/health and HSTS on HTTPS requests", async () => {
    const app = createApp();

    const httpRes = await app.request("http://localhost/api/health", undefined, baseEnv);
    expect(httpRes.status).toBe(200);
    expect(httpRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(httpRes.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(httpRes.headers.get("Cache-Control")).toBe("no-store");
    expect(httpRes.headers.get("X-Request-Id")).toBeTruthy();
    expect(httpRes.headers.get("Strict-Transport-Security")).toBeNull();

    const httpsRes = await app.request("https://financegenzm.app/api/health", undefined, baseEnv);
    expect(httpsRes.status).toBe(200);
    expect(httpsRes.headers.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
  });

  it("applies strict CSP, Permissions-Policy, and HSTS on HTML SPA responses", async () => {
    const app = createApp();
    const mockedAssetsEnv: ApiEnv = {
      ...baseEnv,
      APP_ENV: "production",
      ASSETS: {
        fetch: () =>
          Promise.resolve(
            new Response("<!doctype html><html><body>ok</body></html>", {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            }),
          ),
      } as unknown as Fetcher,
    };

    const htmlRes = await app.request(
      "https://financegenzm.app/beranda",
      undefined,
      mockedAssetsEnv,
    );
    expect(htmlRes.status).toBe(200);
    const csp = htmlRes.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("img-src 'self' blob:");
    expect(htmlRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(htmlRes.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(htmlRes.headers.get("Permissions-Policy")).toBe(
      "camera=(self), geolocation=(), microphone=(self)",
    );
    expect(htmlRes.headers.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
  });

  it("rejects oversized JSON payloads (413) and unauthenticated requests (401) across private routes", async () => {
    const app = createApp();

    const oversizedRes = await app.request(
      "http://localhost/api/sync/push",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(300 * 1024),
        },
        body: "{}",
      },
      baseEnv,
    );
    expect(oversizedRes.status).toBe(413);

    const protectedPaths: Array<{ method: string; path: string }> = [
      { method: "GET", path: "/api/me" },
      { method: "DELETE", path: "/api/account" },
      { method: "GET", path: "/api/sync/pull?since=0" },
      { method: "POST", path: "/api/transactions" },
      { method: "GET", path: "/api/partner" },
      { method: "GET", path: "/api/ai/conversations" },
    ];

    for (const target of protectedPaths) {
      const res = await app.request(
        `http://localhost${target.path}`,
        { method: target.method },
        baseEnv,
      );
      expect(res.status, `${target.method} ${target.path} must require authentication`).toBe(401);
    }
  });
});
