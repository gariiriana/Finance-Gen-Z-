import { customType, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const uint8Blob = customType<{
  data: Uint8Array;
  driverData: ArrayBuffer | Uint8Array | number[];
}>({
  dataType() {
    return "blob";
  },
  toDriver(value: Uint8Array): Uint8Array {
    return value;
  },
  fromDriver(value: ArrayBuffer | Uint8Array | number[]): Uint8Array {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    return new Uint8Array(value);
  },
});

export const receiptBlobs = sqliteTable(
  "receipt_blobs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    keyVersion: text("key_version").notNull(),
    nonce: uint8Blob("nonce").notNull(),
    data: uint8Blob("data").notNull(),
    thumbNonce: uint8Blob("thumb_nonce").notNull(),
    thumb: uint8Blob("thumb").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_rb_user").on(table.userId)],
);

export const avatars = sqliteTable("avatars", {
  userId: text("user_id").primaryKey(),
  mime: text("mime").notNull(),
  data: uint8Blob("data").notNull(),
  etag: text("etag").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
