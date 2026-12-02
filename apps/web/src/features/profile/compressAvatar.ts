const TARGET_SIZE = 160;
const MAX_AVATAR_TARGET_BYTES = 12_288;

async function encodeCanvas(
  canvas: HTMLCanvasElement,
  mime: "image/webp" | "image/jpeg",
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || (mime === "image/webp" && blob.type !== "image/webp")) {
          resolve(null);
          return;
        }
        resolve(blob);
      },
      mime,
      quality,
    );
  });
}

/**
 * Center-crops an image file to 160x160 square and compresses as WebP (<= 12 KB target).
 * Falls back to JPEG if WebP encoding is unavailable in the current browser runtime.
 * Never touches base64 in application data flow.
 */
export async function compressAvatarFile(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D tidak tersedia untuk memproses foto profil.");
    }

    const side = Math.min(bitmap.width, bitmap.height);
    const sx = Math.max(0, Math.floor((bitmap.width - side) / 2));
    const sy = Math.max(0, Math.floor((bitmap.height - side) / 2));
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

    for (const mime of ["image/webp", "image/jpeg"] as const) {
      for (const quality of [0.85, 0.72, 0.58, 0.45]) {
        const blob = await encodeCanvas(canvas, mime, quality);
        if (blob && blob.size <= MAX_AVATAR_TARGET_BYTES) {
          return blob;
        }
      }
      const fallback = await encodeCanvas(canvas, mime, 0.35);
      if (fallback && fallback.size <= 24_000) {
        return fallback;
      }
    }

    throw new Error("Ukuran foto masih terlalu besar. Pilih gambar lain.");
  } finally {
    bitmap.close();
  }
}
