import { validateHandle } from "@fgzm/shared";
import { and, eq, gt, ne } from "drizzle-orm";
import { Hono } from "hono";
import { handleReservations, users } from "../db/schema/core.js";
import { coreDb } from "../db/shard.js";
import { jsonError, type AppContext } from "../lib/errors.js";
import { rateLimitHandle } from "../middleware/rateLimit.js";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const handleRoutes = new Hono<AppContext>();

handleRoutes.get("/:handle", rateLimitHandle, async (c) => {
  const raw = c.req.param("handle");
  const validation = validateHandle(raw);
  if (!validation.ok) {
    return jsonError(c, 400, validation.code, validation.message);
  }

  const uid = c.get("uid");
  const core = coreDb(c.env);
  const handle = validation.handle;

  const [owner] = await core
    .select({ id: users.id })
    .from(users)
    .where(eq(users.handle, handle))
    .limit(1);

  if (owner && owner.id !== uid) {
    return c.json({ handle, available: false, reason: "HANDLE_TAKEN" });
  }

  const cutoff = Date.now() - THIRTY_DAYS_MS;
  const [reserved] = await core
    .select({ userId: handleReservations.userId })
    .from(handleReservations)
    .where(
      and(
        eq(handleReservations.handle, handle),
        gt(handleReservations.releasedAt, cutoff),
        uid ? ne(handleReservations.userId, uid) : undefined,
      ),
    )
    .limit(1);

  if (reserved) {
    return c.json({ handle, available: false, reason: "HANDLE_RESERVED" });
  }

  return c.json({ handle, available: true });
});
