import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  emailVerified: integer("email_verified").notNull().default(0),
  displayName: text("display_name").notNull(),
  handle: text("handle").unique(),
  handleChangedAt: integer("handle_changed_at"),
  photoSource: text("photo_source").notNull().default("none"),
  googlePhotoUrl: text("google_photo_url"),
  profession: text("profession"),
  city: text("city"),
  ageRange: text("age_range"),
  goals: text("goals").notNull().default("[]"),
  payday: integer("payday"),
  settings: text("settings").notNull(),
  shard: integer("shard").notNull(),
  onboardedAt: integer("onboarded_at"),
  tutorialCompletedAt: integer("tutorial_completed_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const handleReservations = sqliteTable("handle_reservations", {
  handle: text("handle").primaryKey(),
  userId: text("user_id").notNull(),
  releasedAt: integer("released_at").notNull(),
});

export const partnerInvites = sqliteTable(
  "partner_invites",
  {
    id: text("id").primaryKey(),
    fromUser: text("from_user").notNull(),
    toUser: text("to_user").notNull(),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    respondedAt: integer("responded_at"),
  },
  (table) => [
    index("idx_inv_to").on(table.toUser, table.status),
    index("idx_inv_from").on(table.fromUser, table.status),
  ],
);

export const partners = sqliteTable("partners", {
  userId: text("user_id").primaryKey(),
  partnerId: text("partner_id").notNull().unique(),
  linkedAt: integer("linked_at").notNull(),
  lastViewedAt: integer("last_viewed_at"),
});

export const partnerEvents = sqliteTable(
  "partner_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    otherUser: text("other_user"),
    at: integer("at").notNull(),
  },
  (table) => [index("idx_pe_user").on(table.userId, table.at)],
);

export const usageCounters = sqliteTable(
  "usage_counters",
  {
    key: text("key").notNull(),
    day: text("day").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.key, table.day] })],
);

export const cronState = sqliteTable("cron_state", {
  name: text("name").primaryKey(),
  cursor: text("cursor"),
  updatedAt: integer("updated_at"),
});
