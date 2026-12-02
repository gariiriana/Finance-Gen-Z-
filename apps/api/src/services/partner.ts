import {
  DEFAULT_USER_SETTINGS,
  MAX_PARTNER_PENDING_INVITES,
  PARTNER_INVITE_TTL_MS,
  PARTNER_LAST_VIEWED_INTERVAL_MS,
  UserSettingsSchema,
  computeBudgetRealization,
  computeRecapMetrics,
  createUlid,
  getBudgetPeriodKey,
  getPeriodRange,
  getTodayWibDate,
  normalizeHandle,
  validateHandle,
  type BudgetPosItem,
  type PartnerBrief,
  type PartnerBudgetPositionDto,
  type PartnerBudgetResponse,
  type PartnerCategoryDto,
  type PartnerGoalsResponse,
  type PartnerInviteDto,
  type PartnerInvitesResponse,
  type PartnerOverviewResponse,
  type PartnerStateResponse,
  type PartnerTransactionDto,
  type PartnerTransactionsResponse,
  type PartnerWalletDto,
  type PeriodMode,
  type PeriodRange,
  type RecapTxInput,
} from "@fgzm/shared";
import { and, desc, eq, gt, inArray, lte, gte, or } from "drizzle-orm";
import { partnerEvents, partnerInvites, partners, users } from "../db/schema/core.js";
import { budgets, categories, goals, transactions, wallets } from "../db/schema/data.js";
import { coreBinding, coreDb, dataDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";
import type { VerifiedTokenClaims } from "../lib/errors.js";

export class PartnerServiceError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409 | 410 | 429,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function toPartnerBrief(row: typeof users.$inferSelect): PartnerBrief {
  return {
    id: row.id,
    displayName: row.displayName,
    handle: row.handle ?? "",
    photoSource:
      row.photoSource === "google" || row.photoSource === "upload" ? row.photoSource : "none",
    googlePhotoUrl: row.googlePhotoUrl ?? null,
    profession: row.profession ?? null,
  };
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function parsePeriodMode(settingsRaw: string, payday: number | null): PeriodMode {
  if (!payday) return "calendar";
  try {
    const parsed = UserSettingsSchema.safeParse(JSON.parse(settingsRaw));
    if (parsed.success && parsed.data.periodMode === "payday") {
      return "payday";
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_USER_SETTINGS.periodMode === "payday" ? "payday" : "calendar";
}

function resolvePeriodRangeForPartner(
  partnerRow: typeof users.$inferSelect,
  periodParam?: string,
): { period: string; range: PeriodRange } {
  const mode = parsePeriodMode(partnerRow.settings, partnerRow.payday);
  const payday = partnerRow.payday ?? null;
  if (periodParam && /^\d{4}-\d{2}$/.test(periodParam)) {
    const anchor = `${periodParam}-01`;
    const range = getPeriodRange(anchor, "monthly", mode, payday);
    return {
      period: getBudgetPeriodKey(mode, range.startDate),
      range,
    };
  }
  const today = getTodayWibDate();
  const range = getPeriodRange(today, "monthly", mode, payday);
  return {
    period: getBudgetPeriodKey(mode, range.startDate),
    range,
  };
}

async function ensureCallerEmailSync(
  env: ApiEnv,
  row: typeof users.$inferSelect,
  claims: VerifiedTokenClaims,
): Promise<typeof users.$inferSelect> {
  if (claims.emailVerified && row.emailVerified === 0) {
    const now = Date.now();
    await coreDb(env)
      .update(users)
      .set({ emailVerified: 1, updatedAt: now })
      .where(eq(users.id, row.id));
    return { ...row, emailVerified: 1, updatedAt: now };
  }
  return row;
}

async function requireActivePartnership(
  env: ApiEnv,
  callerUid: string,
): Promise<{
  linkForCaller: typeof partners.$inferSelect;
  linkForPartner: typeof partners.$inferSelect | null;
  partnerUser: typeof users.$inferSelect;
}> {
  const core = coreDb(env);
  const [linkForCaller] = await core
    .select()
    .from(partners)
    .where(eq(partners.userId, callerUid))
    .limit(1);

  if (!linkForCaller) {
    throw new PartnerServiceError(
      403,
      "PARTNER_NOT_LINKED",
      "Kamu tidak terhubung dalam Mode Berdua.",
    );
  }

  const [partnerUser] = await core
    .select()
    .from(users)
    .where(eq(users.id, linkForCaller.partnerId))
    .limit(1);

  if (!partnerUser) {
    throw new PartnerServiceError(403, "PARTNER_NOT_LINKED", "Akun pasangan sudah tidak tersedia.");
  }

  const [linkForPartner] = await core
    .select()
    .from(partners)
    .where(and(eq(partners.userId, partnerUser.id), eq(partners.partnerId, callerUid)))
    .limit(1);

  return { linkForCaller, linkForPartner: linkForPartner ?? null, partnerUser };
}

async function recordLastViewedThrottled(
  env: ApiEnv,
  ownerUid: string,
  viewerUid: string,
  linkForOwner: typeof partners.$inferSelect | null,
): Promise<void> {
  if (!linkForOwner) return;
  const now = Date.now();
  if (
    linkForOwner.lastViewedAt !== null &&
    now - linkForOwner.lastViewedAt < PARTNER_LAST_VIEWED_INTERVAL_MS
  ) {
    return;
  }
  await coreDb(env)
    .update(partners)
    .set({ lastViewedAt: now })
    .where(and(eq(partners.userId, ownerUid), eq(partners.partnerId, viewerUid)));
}

function toPartnerWalletDto(row: typeof wallets.$inferSelect): PartnerWalletDto {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    balance: row.balance,
    color: row.color,
    archived: row.archived,
    sort: row.sort,
  };
}

function toPartnerCategoryDto(row: typeof categories.$inferSelect): PartnerCategoryDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind === "income" ? "income" : "expense",
    icon: row.icon,
    color: row.color,
  };
}

function toPartnerTransactionDto(row: typeof transactions.$inferSelect): PartnerTransactionDto {
  const txType = row.type === "income" || row.type === "transfer" ? row.type : "expense";
  return {
    id: row.id,
    type: txType,
    amount: row.amount,
    walletId: row.walletId,
    toWalletId: row.toWalletId ?? null,
    categoryId: row.categoryId ?? null,
    goalId: row.goalId ?? null,
    note: row.note,
    merchant: row.merchant ?? null,
    occurredAt: row.occurredAt,
    localDate: row.localDate,
    receiptIds: parseJsonStringArray(row.receiptIds),
    source: row.source,
  };
}

function toRecapInput(row: typeof transactions.$inferSelect): RecapTxInput {
  const txType = row.type === "income" || row.type === "transfer" ? row.type : "expense";
  return {
    id: row.id,
    type: txType,
    amount: row.amount,
    walletId: row.walletId,
    toWalletId: row.toWalletId ?? null,
    categoryId: row.categoryId ?? null,
    note: row.note,
    merchant: row.merchant ?? null,
    occurredAt: row.occurredAt,
    localDate: row.localDate,
    receiptIds: parseJsonStringArray(row.receiptIds),
    deleted: row.deleted,
  };
}

async function loadPartnerWalletsSplit(env: ApiEnv, partnerUid: string, partnerShard: number) {
  const db = dataDb(env, partnerShard);
  const allWallets = await db
    .select()
    .from(wallets)
    .where(and(eq(wallets.userId, partnerUid), eq(wallets.deleted, 0)));

  const visibleWallets = allWallets
    .filter((w) => w.hiddenFromPartner === 0)
    .sort((a, b) => a.sort - b.sort);
  const hiddenIds = new Set(allWallets.filter((w) => w.hiddenFromPartner === 1).map((w) => w.id));
  return { db, visibleWallets, hiddenIds };
}

function isTxVisibleToPartner(
  row: typeof transactions.$inferSelect,
  hiddenIds: Set<string>,
): boolean {
  if (row.deleted !== 0) return false;
  if (hiddenIds.has(row.walletId)) return false;
  if (row.toWalletId && hiddenIds.has(row.toWalletId)) return false;
  return true;
}

export async function getPartnerStateForUser(
  env: ApiEnv,
  uid: string,
): Promise<PartnerStateResponse> {
  const core = coreDb(env);
  const [link] = await core.select().from(partners).where(eq(partners.userId, uid)).limit(1);

  if (link) {
    const [partnerUser] = await core
      .select()
      .from(users)
      .where(eq(users.id, link.partnerId))
      .limit(1);
    if (partnerUser) {
      return {
        partner: toPartnerBrief(partnerUser),
        linkedAt: link.linkedAt,
        lastViewedAt: link.lastViewedAt ?? null,
        unlinkNotice: null,
      };
    }
  }

  const [unlinkEvent] = await core
    .select()
    .from(partnerEvents)
    .where(and(eq(partnerEvents.userId, uid), eq(partnerEvents.kind, "unlinked")))
    .orderBy(desc(partnerEvents.at))
    .limit(1);

  return {
    partner: null,
    linkedAt: null,
    lastViewedAt: null,
    unlinkNotice: unlinkEvent
      ? {
          id: unlinkEvent.id,
          otherHandle: unlinkEvent.otherUser ?? null,
          at: unlinkEvent.at,
        }
      : null,
  };
}

export async function dismissPartnerUnlinkNotice(env: ApiEnv, uid: string): Promise<void> {
  await coreDb(env)
    .update(partnerEvents)
    .set({ kind: "unlinked_seen" })
    .where(and(eq(partnerEvents.userId, uid), eq(partnerEvents.kind, "unlinked")));
}

export async function sendPartnerInvite(
  env: ApiEnv,
  uid: string,
  claims: VerifiedTokenClaims,
  rawHandle: string,
): Promise<PartnerInviteDto> {
  const core = coreDb(env);
  const [callerRaw] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!callerRaw) {
    throw new PartnerServiceError(403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }
  const caller = await ensureCallerEmailSync(env, callerRaw, claims);

  if (!caller.handle) {
    throw new PartnerServiceError(
      400,
      "HANDLE_REQUIRED",
      "Atur @ID kamu terlebih dahulu di Profil sebelum memakai Mode Berdua.",
    );
  }
  if (caller.emailVerified !== 1) {
    throw new PartnerServiceError(
      400,
      "EMAIL_VERIFICATION_REQUIRED",
      "Verifikasi email kamu terlebih dahulu di Profil sebelum mengundang pasangan.",
    );
  }

  const normalized = normalizeHandle(rawHandle);
  const handleValidation = validateHandle(normalized);
  if (!handleValidation.ok) {
    throw new PartnerServiceError(400, "INVALID_HANDLE", handleValidation.message);
  }

  if (normalized === caller.handle) {
    throw new PartnerServiceError(400, "SELF_INVITE", "Tidak bisa mengundang @ID kamu sendiri.");
  }

  const [callerLink] = await core
    .select({ partnerId: partners.partnerId })
    .from(partners)
    .where(eq(partners.userId, uid))
    .limit(1);
  if (callerLink) {
    throw new PartnerServiceError(
      409,
      "ALREADY_PARTNERED",
      "Kamu sudah terhubung dengan pasangan aktif.",
    );
  }

  const [target] = await core.select().from(users).where(eq(users.handle, normalized)).limit(1);
  if (!target) {
    throw new PartnerServiceError(
      404,
      "HANDLE_NOT_FOUND",
      `Pengguna @${normalized} tidak ditemukan.`,
    );
  }
  if (target.emailVerified !== 1) {
    throw new PartnerServiceError(
      400,
      "PARTNER_NOT_VERIFIED",
      `@${normalized} belum memverifikasi emailnya.`,
    );
  }

  const [targetLink] = await core
    .select({ partnerId: partners.partnerId })
    .from(partners)
    .where(eq(partners.userId, target.id))
    .limit(1);
  if (targetLink) {
    throw new PartnerServiceError(
      409,
      "PARTNER_BUSY",
      `@${normalized} sudah terhubung di Mode Berdua.`,
    );
  }

  const now = Date.now();
  const activeOutgoing = await core
    .select()
    .from(partnerInvites)
    .where(
      and(
        eq(partnerInvites.fromUser, uid),
        eq(partnerInvites.status, "pending"),
        gt(partnerInvites.expiresAt, now),
      ),
    );

  if (activeOutgoing.some((inv) => inv.toUser === target.id)) {
    throw new PartnerServiceError(
      409,
      "DUPLICATE_INVITE",
      `Undangan untuk @${normalized} sudah menunggu persetujuan.`,
    );
  }

  if (activeOutgoing.length >= MAX_PARTNER_PENDING_INVITES) {
    throw new PartnerServiceError(
      429,
      "INVITE_LIMIT",
      "Maksimal 3 undangan keluar yang menunggu. Batalkan salah satu terlebih dahulu.",
    );
  }

  const [reversePending] = await core
    .select()
    .from(partnerInvites)
    .where(
      and(
        eq(partnerInvites.fromUser, target.id),
        eq(partnerInvites.toUser, uid),
        eq(partnerInvites.status, "pending"),
        gt(partnerInvites.expiresAt, now),
      ),
    )
    .limit(1);
  if (reversePending) {
    throw new PartnerServiceError(
      409,
      "REVERSE_INVITE_EXISTS",
      `@${normalized} sudah mengundangmu. Terima undangan yang masuk.`,
    );
  }

  const id = createUlid(now);
  const expiresAt = now + PARTNER_INVITE_TTL_MS;
  await core.insert(partnerInvites).values({
    id,
    fromUser: uid,
    toUser: target.id,
    status: "pending",
    createdAt: now,
    expiresAt,
    respondedAt: null,
  });

  return {
    id,
    direction: "outgoing",
    status: "pending",
    createdAt: now,
    expiresAt,
    otherUser: toPartnerBrief(target),
  };
}

export async function listPartnerInvites(
  env: ApiEnv,
  uid: string,
): Promise<PartnerInvitesResponse> {
  const core = coreDb(env);
  const now = Date.now();
  const rows = await core
    .select()
    .from(partnerInvites)
    .where(
      and(
        eq(partnerInvites.status, "pending"),
        gt(partnerInvites.expiresAt, now),
        or(eq(partnerInvites.fromUser, uid), eq(partnerInvites.toUser, uid)),
      ),
    )
    .orderBy(desc(partnerInvites.createdAt));

  if (rows.length === 0) {
    return { incoming: [], outgoing: [] };
  }

  const otherIds = Array.from(
    new Set(rows.map((r) => (r.fromUser === uid ? r.toUser : r.fromUser))),
  );
  const otherUsers = await core.select().from(users).where(inArray(users.id, otherIds));
  const userMap = new Map(otherUsers.map((u) => [u.id, u]));

  const incoming: PartnerInviteDto[] = [];
  const outgoing: PartnerInviteDto[] = [];

  for (const row of rows) {
    const isIncoming = row.toUser === uid;
    const otherUser = userMap.get(isIncoming ? row.fromUser : row.toUser);
    if (!otherUser || !otherUser.handle) continue;
    const dto: PartnerInviteDto = {
      id: row.id,
      direction: isIncoming ? "incoming" : "outgoing",
      status: row.status,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      otherUser: toPartnerBrief(otherUser),
    };
    if (isIncoming) {
      incoming.push(dto);
    } else {
      outgoing.push(dto);
    }
  }

  return { incoming, outgoing };
}

export async function respondPartnerInvite(
  env: ApiEnv,
  uid: string,
  claims: VerifiedTokenClaims,
  inviteId: string,
  action: "accept" | "decline" | "cancel",
): Promise<{ status: string; linkedAt: number | null }> {
  const core = coreDb(env);
  const [invite] = await core
    .select()
    .from(partnerInvites)
    .where(eq(partnerInvites.id, inviteId))
    .limit(1);

  if (!invite) {
    throw new PartnerServiceError(404, "INVITE_NOT_FOUND", "Undangan tidak ditemukan.");
  }

  if (action === "cancel" && invite.fromUser !== uid) {
    throw new PartnerServiceError(403, "FORBIDDEN", "Tidak diizinkan membatalkan undangan ini.");
  }
  if ((action === "accept" || action === "decline") && invite.toUser !== uid) {
    throw new PartnerServiceError(403, "FORBIDDEN", "Tidak diizinkan merespons undangan ini.");
  }

  if (invite.status !== "pending") {
    throw new PartnerServiceError(409, "INVITE_NOT_PENDING", "Undangan sudah tidak aktif.");
  }

  const now = Date.now();
  if (invite.expiresAt <= now) {
    await core
      .update(partnerInvites)
      .set({ status: "expired", respondedAt: now })
      .where(eq(partnerInvites.id, invite.id));
    throw new PartnerServiceError(410, "INVITE_EXPIRED", "Undangan sudah kedaluwarsa.");
  }

  if (action === "decline" || action === "cancel") {
    const nextStatus = action === "decline" ? "declined" : "cancelled";
    await core
      .update(partnerInvites)
      .set({ status: nextStatus, respondedAt: now })
      .where(eq(partnerInvites.id, invite.id));
    return { status: nextStatus, linkedAt: null };
  }

  const [acceptorRaw] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  const [inviter] = await core.select().from(users).where(eq(users.id, invite.fromUser)).limit(1);
  if (!acceptorRaw || !inviter) {
    throw new PartnerServiceError(404, "USER_NOT_FOUND", "Salah satu akun tidak ditemukan.");
  }

  const acceptor = await ensureCallerEmailSync(env, acceptorRaw, claims);
  if (!acceptor.handle || acceptor.emailVerified !== 1) {
    throw new PartnerServiceError(
      400,
      "PARTNER_REQUIREMENTS",
      "Pastikan @ID sudah diatur dan email sudah terverifikasi sebelum menerima undangan.",
    );
  }
  if (!inviter.handle || inviter.emailVerified !== 1) {
    throw new PartnerServiceError(
      400,
      "PARTNER_REQUIREMENTS",
      "Pengirim undangan belum memenuhi syarat @ID dan verifikasi email.",
    );
  }

  const existingLinks = await core
    .select()
    .from(partners)
    .where(or(eq(partners.userId, acceptor.id), eq(partners.userId, inviter.id)))
    .limit(1);
  if (existingLinks.length > 0) {
    throw new PartnerServiceError(
      409,
      "ALREADY_PARTNERED",
      "Salah satu pengguna sudah terhubung di Mode Berdua.",
    );
  }

  const binding = coreBinding(env);
  try {
    await binding.batch([
      binding
        .prepare(
          "UPDATE partner_invites SET status = 'accepted', responded_at = ? WHERE id = ? AND to_user = ? AND status = 'pending'",
        )
        .bind(now, invite.id, uid),
      binding
        .prepare(
          "INSERT INTO partners (user_id, partner_id, linked_at, last_viewed_at) VALUES (?, ?, ?, NULL)",
        )
        .bind(inviter.id, acceptor.id, now),
      binding
        .prepare(
          "INSERT INTO partners (user_id, partner_id, linked_at, last_viewed_at) VALUES (?, ?, ?, NULL)",
        )
        .bind(acceptor.id, inviter.id, now),
      binding
        .prepare(
          "INSERT INTO partner_events (id, user_id, kind, other_user, at) VALUES (?, ?, 'linked', ?, ?)",
        )
        .bind(createUlid(now), acceptor.id, inviter.handle, now),
      binding
        .prepare(
          "UPDATE partner_events SET kind = 'unlinked_seen' WHERE kind = 'unlinked' AND user_id IN (?, ?)",
        )
        .bind(acceptor.id, inviter.id),
      binding
        .prepare(
          "UPDATE partner_invites SET status = 'cancelled', responded_at = ? WHERE status = 'pending' AND id != ? AND (from_user IN (?, ?) OR to_user IN (?, ?))",
        )
        .bind(now, invite.id, acceptor.id, inviter.id, acceptor.id, inviter.id),
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE") || msg.includes("PRIMARY KEY") || msg.includes("constraint")) {
      throw new PartnerServiceError(
        409,
        "ALREADY_PARTNERED",
        "Tidak bisa terhubung lebih dari satu pasangan aktif.",
      );
    }
    throw err;
  }

  return { status: "accepted", linkedAt: now };
}

export async function unlinkPartner(
  env: ApiEnv,
  uid: string,
): Promise<{ ok: true; unlinked: boolean }> {
  const core = coreDb(env);
  const [link] = await core.select().from(partners).where(eq(partners.userId, uid)).limit(1);
  if (!link) {
    return { ok: true, unlinked: false };
  }

  const [callerRow] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  const callerLabel = callerRow?.handle ?? callerRow?.displayName ?? null;
  const partnerId = link.partnerId;
  const now = Date.now();
  const binding = coreBinding(env);

  await binding.batch([
    binding
      .prepare(
        "DELETE FROM partners WHERE (user_id = ? AND partner_id = ?) OR (user_id = ? AND partner_id = ?)",
      )
      .bind(uid, partnerId, partnerId, uid),
    binding
      .prepare(
        "INSERT INTO partner_events (id, user_id, kind, other_user, at) VALUES (?, ?, 'unlinked', ?, ?)",
      )
      .bind(createUlid(now), partnerId, callerLabel, now),
    binding
      .prepare(
        "INSERT INTO partner_events (id, user_id, kind, other_user, at) VALUES (?, ?, 'unlinked_self', ?, ?)",
      )
      .bind(createUlid(now + 1), uid, partnerId, now),
  ]);

  return { ok: true, unlinked: true };
}

function buildPartnerBudgetPositions(
  posRaw: string,
  totalAmount: number,
  basis: "manual" | "income",
  recomputedIncome: number,
  visibleTxs: (typeof transactions.$inferSelect)[],
  periodRange: PeriodRange,
  expenseCategories: (typeof categories.$inferSelect)[],
): PartnerBudgetPositionDto[] {
  let posList: BudgetPosItem[] = [];
  try {
    const parsed: unknown = JSON.parse(posRaw);
    if (Array.isArray(parsed)) {
      posList = parsed as BudgetPosItem[];
    }
  } catch {
    posList = [];
  }
  if (posList.length === 0) return [];

  const effectiveTotal = basis === "income" ? recomputedIncome : totalAmount;
  const realization = computeBudgetRealization({
    totalAmount: effectiveTotal,
    positions: posList,
    transactions: visibleTxs.map((t) => ({
      id: t.id,
      type: t.type === "income" || t.type === "transfer" ? t.type : "expense",
      amount: t.amount,
      categoryId: t.categoryId ?? null,
      localDate: t.localDate,
      deleted: t.deleted,
    })),
    startDate: periodRange.startDate,
    endDate: periodRange.endDate,
    expenseCategories: expenseCategories.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
    })),
  });

  return realization.positions.map((item) => ({
    id: item.id,
    name: item.name,
    bp: item.bp,
    amount: item.allocatedAmount,
    spent: item.spentAmount,
    remaining: item.remainingAmount,
    status: item.status,
    color: item.color,
    categoryIds: item.categoryIds,
  }));
}

export async function getPartnerOverview(
  env: ApiEnv,
  callerUid: string,
  periodParam?: string,
): Promise<PartnerOverviewResponse> {
  const { linkForPartner, partnerUser } = await requireActivePartnership(env, callerUid);
  await recordLastViewedThrottled(env, partnerUser.id, callerUid, linkForPartner);

  const { period, range } = resolvePeriodRangeForPartner(partnerUser, periodParam);
  const { db, visibleWallets, hiddenIds } = await loadPartnerWalletsSplit(
    env,
    partnerUser.id,
    partnerUser.shard,
  );

  const [categoryRows, periodTxRows, budgetRows] = await Promise.all([
    db
      .select()
      .from(categories)
      .where(and(eq(categories.userId, partnerUser.id), eq(categories.deleted, 0))),
    db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, partnerUser.id),
          eq(transactions.deleted, 0),
          gte(transactions.localDate, range.startDate),
          lte(transactions.localDate, range.endDate),
        ),
      )
      .orderBy(desc(transactions.occurredAt), desc(transactions.id)),
    db
      .select()
      .from(budgets)
      .where(
        and(eq(budgets.userId, partnerUser.id), eq(budgets.period, period), eq(budgets.deleted, 0)),
      )
      .limit(1),
  ]);

  const visiblePeriodTxs = periodTxRows.filter((row) => isTxVisibleToPartner(row, hiddenIds));
  const summary = computeRecapMetrics(visiblePeriodTxs.map(toRecapInput), [], range);
  const totalBalance = visibleWallets
    .filter((w) => w.archived === 0)
    .reduce((sum, w) => sum + w.balance, 0);

  const expenseCategories = categoryRows.filter((c) => c.kind === "expense");
  const activeBudget = budgetRows[0];
  const budgetRealization = activeBudget
    ? buildPartnerBudgetPositions(
        activeBudget.pos,
        activeBudget.totalAmount,
        activeBudget.basis === "income" ? "income" : "manual",
        summary.income,
        visiblePeriodTxs,
        range,
        expenseCategories,
      )
    : null;

  return {
    partner: toPartnerBrief(partnerUser),
    period,
    periodRange: {
      startDate: range.startDate,
      endDate: range.endDate,
      label: range.label,
    },
    wallets: visibleWallets.map(toPartnerWalletDto),
    hiddenWalletsCount: hiddenIds.size,
    totalBalance,
    categories: categoryRows.map(toPartnerCategoryDto),
    summary: {
      income: summary.income,
      expense: summary.expense,
      net: summary.net,
      txCount: summary.txCount,
    },
    budgetRealization,
    recentTransactions: visiblePeriodTxs.slice(0, 10).map(toPartnerTransactionDto),
  };
}

export async function getPartnerTransactions(
  env: ApiEnv,
  callerUid: string,
  params: { from?: string; to?: string; cursor?: string; limit?: number },
): Promise<PartnerTransactionsResponse> {
  const { linkForPartner, partnerUser } = await requireActivePartnership(env, callerUid);
  await recordLastViewedThrottled(env, partnerUser.id, callerUid, linkForPartner);

  const { range } = resolvePeriodRangeForPartner(partnerUser);
  const from =
    params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : range.startDate;
  const to = params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : range.endDate;
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 100);

  let cursorAt: number | null = null;
  let cursorId: string | null = null;
  if (params.cursor) {
    const parts = params.cursor.split(":");
    const parsedAt = Number(parts[0]);
    if (Number.isFinite(parsedAt) && parts[1]) {
      cursorAt = parsedAt;
      cursorId = parts[1];
    }
  }

  const { db, visibleWallets, hiddenIds } = await loadPartnerWalletsSplit(
    env,
    partnerUser.id,
    partnerUser.shard,
  );

  const [categoryRows, txRows] = await Promise.all([
    db
      .select()
      .from(categories)
      .where(and(eq(categories.userId, partnerUser.id), eq(categories.deleted, 0))),
    db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, partnerUser.id),
          eq(transactions.deleted, 0),
          gte(transactions.localDate, from),
          lte(transactions.localDate, to),
        ),
      )
      .orderBy(desc(transactions.occurredAt), desc(transactions.id)),
  ]);

  const visibleTxs = txRows.filter((row) => {
    if (!isTxVisibleToPartner(row, hiddenIds)) return false;
    if (cursorAt !== null && cursorId !== null) {
      if (row.occurredAt > cursorAt) return false;
      if (row.occurredAt === cursorAt && row.id >= cursorId) return false;
    }
    return true;
  });

  const page = visibleTxs.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor =
    visibleTxs.length > limit && last ? `${String(last.occurredAt)}:${last.id}` : null;

  return {
    partner: toPartnerBrief(partnerUser),
    wallets: visibleWallets.map(toPartnerWalletDto),
    categories: categoryRows.map(toPartnerCategoryDto),
    hiddenWalletsCount: hiddenIds.size,
    transactions: page.map(toPartnerTransactionDto),
    nextCursor,
  };
}

export async function getPartnerBudget(
  env: ApiEnv,
  callerUid: string,
  periodParam?: string,
): Promise<PartnerBudgetResponse> {
  const { linkForPartner, partnerUser } = await requireActivePartnership(env, callerUid);
  await recordLastViewedThrottled(env, partnerUser.id, callerUid, linkForPartner);

  const { period, range } = resolvePeriodRangeForPartner(partnerUser, periodParam);
  const { db, hiddenIds } = await loadPartnerWalletsSplit(env, partnerUser.id, partnerUser.shard);

  const [budgetRows, categoryRows, periodTxRows] = await Promise.all([
    db
      .select()
      .from(budgets)
      .where(
        and(eq(budgets.userId, partnerUser.id), eq(budgets.period, period), eq(budgets.deleted, 0)),
      )
      .limit(1),
    db
      .select()
      .from(categories)
      .where(and(eq(categories.userId, partnerUser.id), eq(categories.deleted, 0))),
    db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, partnerUser.id),
          eq(transactions.deleted, 0),
          gte(transactions.localDate, range.startDate),
          lte(transactions.localDate, range.endDate),
        ),
      ),
  ]);

  const activeBudget = budgetRows[0];
  const visibleTxs = periodTxRows.filter((row) => isTxVisibleToPartner(row, hiddenIds));
  const summary = computeRecapMetrics(visibleTxs.map(toRecapInput), [], range);
  const expenseCategories = categoryRows.filter((c) => c.kind === "expense");

  if (!activeBudget) {
    return {
      partner: toPartnerBrief(partnerUser),
      period,
      periodRange: {
        startDate: range.startDate,
        endDate: range.endDate,
        label: range.label,
      },
      totalAmount: 0,
      basis: null,
      hiddenWalletsCount: hiddenIds.size,
      positions: [],
    };
  }

  const basis = activeBudget.basis === "income" ? "income" : "manual";
  const positions = buildPartnerBudgetPositions(
    activeBudget.pos,
    activeBudget.totalAmount,
    basis,
    summary.income,
    visibleTxs,
    range,
    expenseCategories,
  );

  return {
    partner: toPartnerBrief(partnerUser),
    period,
    periodRange: {
      startDate: range.startDate,
      endDate: range.endDate,
      label: range.label,
    },
    totalAmount: basis === "income" ? summary.income : activeBudget.totalAmount,
    basis,
    hiddenWalletsCount: hiddenIds.size,
    positions,
  };
}

export async function getPartnerGoals(
  env: ApiEnv,
  callerUid: string,
): Promise<PartnerGoalsResponse> {
  const { linkForPartner, partnerUser } = await requireActivePartnership(env, callerUid);
  await recordLastViewedThrottled(env, partnerUser.id, callerUid, linkForPartner);

  const { db, hiddenIds } = await loadPartnerWalletsSplit(env, partnerUser.id, partnerUser.shard);
  const rows = await db
    .select()
    .from(goals)
    .where(and(eq(goals.userId, partnerUser.id), eq(goals.deleted, 0)));

  return {
    partner: toPartnerBrief(partnerUser),
    goals: rows.map((row) => ({
      id: row.id,
      name: row.name,
      targetAmount: row.targetAmount,
      savedAmount: row.savedAmount,
      deadline: row.deadline ?? null,
      walletId: row.walletId && hiddenIds.has(row.walletId) ? null : (row.walletId ?? null),
      color: row.color,
      archived: row.archived,
    })),
  };
}
