import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiEnv } from "../env.js";

export type AppVariables = {
  requestId: string;
  uid?: string;
  tokenClaims?: VerifiedTokenClaims;
  userShard?: number;
};

export type AppContext = {
  Bindings: ApiEnv;
  Variables: AppVariables;
};

export interface VerifiedTokenClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  authTime: number;
}

export function jsonError(
  c: Context<AppContext>,
  status: ContentfulStatusCode,
  code: string,
  message: string,
) {
  return c.json({ error: { code, message } }, status);
}
