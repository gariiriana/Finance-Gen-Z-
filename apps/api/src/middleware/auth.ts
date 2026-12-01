import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import type { JSONWebKeySet } from "jose";
import { users } from "../db/schema/core.js";
import { coreDb } from "../db/shard.js";
import { jsonError, type AppContext } from "../lib/errors.js";
import { AuthVerificationError, verifyFirebaseToken } from "../lib/jwt.js";

export function createAuthMiddleware(options?: {
  jwksOverride?: JSONWebKeySet;
}): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    const authHeader = c.req.header("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonError(
        c,
        401,
        "UNAUTHORIZED",
        "Sesi masuk diperlukan. Silakan masuk terlebih dahulu.",
      );
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      return jsonError(c, 401, "UNAUTHORIZED", "Token sesi kosong.");
    }

    try {
      const claims = await verifyFirebaseToken(token, c.env, options);
      c.set("uid", claims.uid);
      c.set("tokenClaims", claims);

      const db = coreDb(c.env);
      const [userRow] = await db
        .select({ id: users.id, shard: users.shard })
        .from(users)
        .where(eq(users.id, claims.uid))
        .limit(1);

      if (!userRow) {
        const isBootstrap = c.req.method === "POST" && c.req.path === "/api/me/bootstrap";
        if (!isBootstrap) {
          return jsonError(
            c,
            403,
            "NOT_BOOTSTRAPPED",
            "Akun belum disiapkan. Selesaikan inisialisasi akun terlebih dahulu.",
          );
        }
      } else {
        c.set("userShard", userRow.shard);
      }

      await next();
    } catch (err) {
      if (err instanceof AuthVerificationError || err instanceof Error) {
        return jsonError(
          c,
          401,
          "UNAUTHORIZED",
          "Sesi masuk tidak valid atau sudah berakhir. Silakan masuk lagi.",
        );
      }
      throw err;
    }
  };
}
