import { SendPartnerInviteSchema } from "@fgzm/shared";
import { Hono, type Context } from "hono";
import { jsonError, type AppContext } from "../lib/errors.js";
import {
  PartnerServiceError,
  dismissPartnerUnlinkNotice,
  getPartnerBudget,
  getPartnerGoals,
  getPartnerOverview,
  getPartnerStateForUser,
  getPartnerTransactions,
  listPartnerInvites,
  respondPartnerInvite,
  sendPartnerInvite,
  unlinkPartner,
} from "../services/partner.js";

export const partnerRoutes = new Hono<AppContext>();

function handlePartnerError(c: Context<AppContext>, err: unknown): Response {
  if (err instanceof PartnerServiceError) {
    return jsonError(c, err.status, err.code, err.message);
  }
  throw err;
}

partnerRoutes.get("/", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  const state = await getPartnerStateForUser(c.env, uid);
  return c.json(state);
});

partnerRoutes.delete("/", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  const res = await unlinkPartner(c.env, uid);
  return c.json(res);
});

partnerRoutes.post("/notice/dismiss", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  await dismissPartnerUnlinkNotice(c.env, uid);
  return c.json({ ok: true });
});

partnerRoutes.get("/invites", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  const invites = await listPartnerInvites(c.env, uid);
  return c.json(invites);
});

partnerRoutes.post("/invites", async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const rawBody: unknown = await c.req.json().catch(() => null);
  const parsed = SendPartnerInviteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(c, 400, "VALIDATION_ERROR", "@ID tujuan wajib diisi.");
  }

  try {
    const invite = await sendPartnerInvite(c.env, uid, claims, parsed.data.handle);
    return c.json({ invite }, 201);
  } catch (err) {
    return handlePartnerError(c, err);
  }
});

async function handleInviteAction(
  c: Context<AppContext>,
  action: "accept" | "decline" | "cancel",
): Promise<Response> {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const inviteId = c.req.param("id") ?? "";
  try {
    const result = await respondPartnerInvite(c.env, uid, claims, inviteId, action);
    return c.json(result);
  } catch (err) {
    return handlePartnerError(c, err);
  }
}

partnerRoutes.post("/invites/:id/accept", (c) => handleInviteAction(c, "accept"));
partnerRoutes.post("/invites/:id/decline", (c) => handleInviteAction(c, "decline"));
partnerRoutes.post("/invites/:id/cancel", (c) => handleInviteAction(c, "cancel"));

partnerRoutes.get("/overview", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  const period = c.req.query("period");
  try {
    const overview = await getPartnerOverview(c.env, uid, period);
    return c.json(overview);
  } catch (err) {
    return handlePartnerError(c, err);
  }
});

partnerRoutes.get("/transactions", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  const from = c.req.query("from");
  const to = c.req.query("to");
  const cursor = c.req.query("cursor");
  const limitRaw = c.req.query("limit");
  const limitNum = limitRaw ? Number(limitRaw) : undefined;
  try {
    const txs = await getPartnerTransactions(c.env, uid, {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(cursor ? { cursor } : {}),
      ...(limitNum && Number.isFinite(limitNum) ? { limit: limitNum } : {}),
    });
    return c.json(txs);
  } catch (err) {
    return handlePartnerError(c, err);
  }
});

partnerRoutes.get("/budget", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  const period = c.req.query("period");
  try {
    const budget = await getPartnerBudget(c.env, uid, period);
    return c.json(budget);
  } catch (err) {
    return handlePartnerError(c, err);
  }
});

partnerRoutes.get("/goals", async (c) => {
  const uid = c.get("uid");
  if (!uid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }
  try {
    const goalsData = await getPartnerGoals(c.env, uid);
    return c.json(goalsData);
  } catch (err) {
    return handlePartnerError(c, err);
  }
});
