import { env, exports } from "cloudflare:workers";
import { APP_NAME, computeShard } from "@fgzm/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { coreDb, dataDb, mediaDb } from "../src/db/shard.js";
import { users } from "../src/db/schema/core.js";
import { wallets } from "../src/db/schema/data.js";
import { receiptBlobs } from "../src/db/schema/media.js";
import type { ApiEnv } from "../src/env.js";

const typedEnv = env as unknown as ApiEnv;

describe("API foundation", () => {
  it("responds ok on GET /api/health with security headers", async () => {
    const res = await exports.default.fetch("https://example.com/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();

    const body = await res.json<{ ok: boolean; app: string; db: string }>();
    expect(body).toMatchObject({
      ok: true,
      app: APP_NAME,
      db: "ok",
    });
  });

  it("routes CORE, DATA_n, and MEDIA_n through shard router", async () => {
    const uid = "test-user-1";
    const shard = computeShard(uid);

    const core = coreDb(typedEnv);
    await core.insert(users).values({
      id: uid,
      email: "user@example.com",
      displayName: "User Satu",
      settings: "{}",
      shard,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });

    const data = dataDb(typedEnv, shard);
    await data.insert(wallets).values({
      id: "w-1",
      userId: uid,
      name: "Tunai",
      type: "cash",
      openingBalance: 0,
      balance: 0,
      color: "#7B1F24",
      updatedSeq: 1,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });

    const media = mediaDb(typedEnv, shard);
    const cipherBytes = new Uint8Array([4, 5, 6]);
    await media.insert(receiptBlobs).values({
      id: "r-1",
      userId: uid,
      keyVersion: "v1",
      nonce: new Uint8Array([1, 2, 3]),
      data: cipherBytes,
      thumbNonce: new Uint8Array([7, 8, 9]),
      thumb: new Uint8Array([10, 11, 12]),
      sha256: "abc",
      createdAt: 1700000000000,
    });

    const [saved] = await media.select().from(receiptBlobs).where(eq(receiptBlobs.id, "r-1"));
    expect(saved).toBeDefined();
    expect(saved?.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(saved?.data ?? [])).toEqual([4, 5, 6]);

    expect(() => dataDb(typedEnv, -1)).toThrow(RangeError);
    expect(() => dataDb(typedEnv, 4)).toThrow(RangeError);
    expect(() => mediaDb(typedEnv, 99)).toThrow(RangeError);
  });

  it("uses indexes on sync and date queries (EXPLAIN QUERY PLAN)", async () => {
    const plan = await typedEnv.DATA_0.prepare(
      "EXPLAIN QUERY PLAN SELECT id FROM transactions WHERE user_id = ? AND local_date >= ?",
    )
      .bind("u1", "2026-12-01")
      .all<{ detail: string }>();

    const details = plan.results.map((r) => r.detail).join(" ");
    expect(details).toContain("USING INDEX idx_tx_date");
  });
});
