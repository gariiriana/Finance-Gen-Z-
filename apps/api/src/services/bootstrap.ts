import {
  DEFAULT_CATEGORIES,
  DEFAULT_USER_SETTINGS,
  DEFAULT_WALLET_COLOR,
  DEFAULT_WALLET_NAME,
  UserSettingsSchema,
  computeShard,
  defaultCategoryId,
  defaultWalletId,
  type MeResponse,
  type UserSettings,
} from "@fgzm/shared";
import { and, eq, lte, sql } from "drizzle-orm";
import type { ApiEnv } from "../env.js";
import type { VerifiedTokenClaims } from "../lib/errors.js";
import { partnerInvites, users } from "../db/schema/core.js";
import { receiptsIndex } from "../db/schema/data.js";
import { coreDb, dataBinding, dataDb } from "../db/shard.js";

function parseJsonArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function parseSettings(raw: string): UserSettings {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = UserSettingsSchema.safeParse(parsed);
    return result.success ? result.data : { ...DEFAULT_USER_SETTINGS };
  } catch {
    return { ...DEFAULT_USER_SETTINGS };
  }
}

function deriveDisplayName(claims: VerifiedTokenClaims): string {
  if (claims.name && claims.name.trim().length >= 2) {
    return claims.name.trim().slice(0, 40);
  }
  const emailPrefix = claims.email.split("@")[0]?.trim() ?? "";
  if (emailPrefix.length >= 2) {
    return emailPrefix.slice(0, 40);
  }
  return "Pengguna";
}

export async function buildMeResponse(
  env: ApiEnv,
  userRow: typeof users.$inferSelect,
  claims: VerifiedTokenClaims,
): Promise<MeResponse> {
  const core = coreDb(env);
  let emailVerified = userRow.emailVerified === 1;

  if (claims.emailVerified !== emailVerified || (claims.email && claims.email !== userRow.email)) {
    const now = Date.now();
    await core
      .update(users)
      .set({
        emailVerified: claims.emailVerified ? 1 : 0,
        email: claims.email || userRow.email,
        updatedAt: now,
      })
      .where(eq(users.id, userRow.id));
    emailVerified = claims.emailVerified;
  }

  const [inviteCountRow] = await core
    .select({ count: sql<number>`count(*)` })
    .from(partnerInvites)
    .where(and(eq(partnerInvites.toUser, userRow.id), eq(partnerInvites.status, "pending")));

  const retentionWarningCutoff = Date.now() + 7 * 24 * 60 * 60 * 1000;

  const data = dataDb(env, userRow.shard);
  const [expiringRow] = await data
    .select({ count: sql<number>`count(*)` })
    .from(receiptsIndex)
    .where(
      and(
        eq(receiptsIndex.userId, userRow.id),
        eq(receiptsIndex.deleted, 0),
        lte(receiptsIndex.expiresAt, retentionWarningCutoff),
      ),
    );

  return {
    id: userRow.id,
    email: claims.email || userRow.email,
    emailVerified,
    displayName: userRow.displayName,
    handle: userRow.handle ?? null,
    photoSource:
      userRow.photoSource === "google" || userRow.photoSource === "upload"
        ? userRow.photoSource
        : "none",
    googlePhotoUrl: userRow.googlePhotoUrl ?? null,
    profession: userRow.profession ?? null,
    city: userRow.city ?? null,
    ageRange: userRow.ageRange ?? null,
    goals: parseJsonArray(userRow.goals),
    payday: userRow.payday ?? null,
    settings: parseSettings(userRow.settings),
    shard: userRow.shard,
    onboardedAt: userRow.onboardedAt ?? null,
    tutorialCompletedAt: userRow.tutorialCompletedAt ?? null,
    pendingInvitesCount: inviteCountRow?.count ?? 0,
    expiringReceiptsCount: expiringRow?.count ?? 0,
  };
}

export async function bootstrapUser(
  env: ApiEnv,
  claims: VerifiedTokenClaims,
): Promise<{ user: MeResponse; created: boolean }> {
  const core = coreDb(env);
  const [existing] = await core.select().from(users).where(eq(users.id, claims.uid)).limit(1);

  if (existing) {
    return {
      user: await buildMeResponse(env, existing, claims),
      created: false,
    };
  }

  const now = Date.now();
  const shard = computeShard(claims.uid);
  const displayName = deriveDisplayName(claims);
  const photoSource = claims.picture ? "google" : "none";
  const settingsJson = JSON.stringify(DEFAULT_USER_SETTINGS);

  await core
    .insert(users)
    .values({
      id: claims.uid,
      email: claims.email,
      emailVerified: claims.emailVerified ? 1 : 0,
      displayName,
      photoSource,
      googlePhotoUrl: claims.picture,
      goals: "[]",
      settings: settingsJson,
      shard,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: users.id });

  const [userRow] = await core.select().from(users).where(eq(users.id, claims.uid)).limit(1);

  if (!userRow) {
    throw new Error("Gagal membuat data pengguna di CORE.");
  }

  const binding = dataBinding(env, userRow.shard);
  const statements: D1PreparedStatement[] = [
    binding
      .prepare(
        "INSERT OR IGNORE INTO user_state (user_id, seq, receipt_count, receipt_bytes, updated_at) VALUES (?, 1, 0, 0, ?)",
      )
      .bind(userRow.id, now),
    binding
      .prepare(
        "INSERT OR IGNORE INTO wallets (id, user_id, name, type, opening_balance, balance, color, hidden_from_partner, archived, sort, updated_seq, deleted, created_at, updated_at) VALUES (?, ?, ?, 'cash', 0, 0, ?, 0, 0, 0, 1, 0, ?, ?)",
      )
      .bind(
        defaultWalletId(userRow.id),
        userRow.id,
        DEFAULT_WALLET_NAME,
        DEFAULT_WALLET_COLOR,
        now,
        now,
      ),
  ];

  for (const cat of DEFAULT_CATEGORIES) {
    statements.push(
      binding
        .prepare(
          "INSERT OR IGNORE INTO categories (id, user_id, name, kind, icon, color, archived, sort, updated_seq, deleted, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, 0, ?)",
        )
        .bind(
          defaultCategoryId(userRow.id, cat.slug),
          userRow.id,
          cat.name,
          cat.kind,
          cat.icon,
          cat.color,
          cat.sort,
          now,
        ),
    );
  }

  await binding.batch(statements);

  return {
    user: await buildMeResponse(env, userRow, claims),
    created: true,
  };
}
