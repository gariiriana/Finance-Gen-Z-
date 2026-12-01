import { and, desc, eq, gte, lte } from "drizzle-orm";
import { Hono } from "hono";
import { transactions } from "../db/schema/data.js";
import { dataDb } from "../db/shard.js";
import { jsonError, type AppContext } from "../lib/errors.js";

export const transactionRoutes = new Hono<AppContext>();

transactionRoutes.get("/", async (c) => {
  const uid = c.get("uid");
  const shard = c.get("userShard");
  if (!uid || shard === undefined) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const month = c.req.query("month") ?? "";
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return jsonError(c, 400, "VALIDATION_ERROR", "Format bulan harus YYYY-MM.");
  }

  const startDate = `${month}-01`;
  const endDate = `${month}-31`;
  const db = dataDb(c.env, shard);

  const rows = await db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, uid),
        gte(transactions.localDate, startDate),
        lte(transactions.localDate, endDate),
        eq(transactions.deleted, 0),
      ),
    )
    .orderBy(desc(transactions.occurredAt));

  return c.json({ month, transactions: rows });
});
