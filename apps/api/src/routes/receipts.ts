import { Hono, type Context } from "hono";
import { jsonError, type AppContext } from "../lib/errors.js";
import { rateLimitUpload } from "../middleware/rateLimit.js";
import {
  ReceiptServiceError,
  deleteReceiptForUser,
  getReceiptBinaryForCaller,
  uploadReceiptForUser,
} from "../services/receipts.js";

export const receiptRoutes = new Hono<AppContext>();

receiptRoutes.post("/", rateLimitUpload, async (c) => {
  const uid = c.get("uid");
  const shard = c.get("userShard");
  if (!uid || shard === undefined) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  let formData: FormData;
  try {
    formData = await c.req.formData();
  } catch {
    return jsonError(c, 400, "VALIDATION_ERROR", "Format upload harus multipart form-data.");
  }

  const imagePart = formData.get("image");
  const thumbPart = formData.get("thumb");
  const txIdRaw = formData.get("txId");

  if (!(imagePart instanceof Blob) || !(thumbPart instanceof Blob)) {
    return jsonError(c, 400, "VALIDATION_ERROR", "File struk dan thumbnail wajib dilampirkan.");
  }

  const imageBytes = new Uint8Array(await imagePart.arrayBuffer());
  const thumbBytes = new Uint8Array(await thumbPart.arrayBuffer());
  const txId = typeof txIdRaw === "string" && txIdRaw.trim().length > 0 ? txIdRaw.trim() : null;

  try {
    const receipt = await uploadReceiptForUser(c.env, uid, shard, {
      imageBytes,
      thumbBytes,
      txId,
    });
    return c.json({ receipt }, 201);
  } catch (err) {
    if (err instanceof ReceiptServiceError) {
      return jsonError(c, err.status, err.code, err.message);
    }
    throw err;
  }
});

async function serveReceiptVariant(
  c: Context<AppContext>,
  variant: "full" | "thumb",
): Promise<Response> {
  const uid = c.get("uid");
  const shard = c.get("userShard");
  if (!uid || shard === undefined) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const receiptId = c.req.param("id") ?? "";
  const result = await getReceiptBinaryForCaller(c.env, uid, shard, receiptId, variant);
  if (!result) {
    return jsonError(c, 404, "NOT_FOUND", "Struk tidak ditemukan atau sudah kedaluwarsa.");
  }

  const etag = `"${result.sha256}"`;
  const ifNoneMatch = c.req.header("If-None-Match");
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, max-age=86400",
      },
    });
  }

  return new Response(new Uint8Array(result.bytes), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=86400",
      ETag: etag,
    },
  });
}

receiptRoutes.get("/:id", (c) => serveReceiptVariant(c, "full"));
receiptRoutes.get("/:id/thumb", (c) => serveReceiptVariant(c, "thumb"));

receiptRoutes.delete("/:id", async (c) => {
  const uid = c.get("uid");
  const shard = c.get("userShard");
  if (!uid || shard === undefined) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const receiptId = c.req.param("id");
  const deleted = await deleteReceiptForUser(c.env, uid, shard, receiptId);
  if (!deleted) {
    return jsonError(c, 404, "NOT_FOUND", "Struk tidak ditemukan.");
  }

  return c.json({ ok: true });
});
