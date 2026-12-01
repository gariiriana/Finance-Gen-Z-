export const RESERVED_HANDLES = new Set<string>([
  "admin",
  "administrator",
  "support",
  "help",
  "financegenzm",
  "financegenz",
  "genzm",
  "zm",
  "official",
  "cs",
  "root",
  "system",
  "api",
  "www",
  "mail",
  "null",
  "undefined",
  "me",
  "settings",
  "login",
  "signup",
  "moderator",
  "staff",
  // Common Indonesian & English profanity blocklist
  "anjing",
  "bangsat",
  "babi",
  "bajingan",
  "kontol",
  "memek",
  "ngentot",
  "jembut",
  "tolol",
  "goblok",
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "dick",
  "pussy",
]);

export type HandleValidationResult =
  | { ok: true; handle: string }
  | { ok: false; code: "HANDLE_INVALID" | "HANDLE_RESERVED"; message: string };

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, "").toLowerCase();
}

/**
 * Validates @ID rules (PRD F12):
 * - 4..20 chars, only a-z, 0-9, ., _
 * - starts with [a-z], does not end with . or _
 * - no consecutive separators: .., __, ._, _.
 * - not in reserved/profanity list
 */
export function validateHandle(raw: string): HandleValidationResult {
  const handle = normalizeHandle(raw);

  if (handle.length < 4 || handle.length > 20) {
    return {
      ok: false,
      code: "HANDLE_INVALID",
      message: "@ID harus 4–20 karakter.",
    };
  }

  if (!/^[a-z][a-z0-9._]*[a-z0-9]$/.test(handle)) {
    return {
      ok: false,
      code: "HANDLE_INVALID",
      message:
        "@ID hanya boleh huruf kecil, angka, titik, atau garis bawah, diawali huruf dan tidak diakhiri tanda baca.",
    };
  }

  if (/(\.\.|__|\._|_\.)/.test(handle)) {
    return {
      ok: false,
      code: "HANDLE_INVALID",
      message: "@ID tidak boleh memakai titik atau garis bawah berurutan.",
    };
  }

  if (RESERVED_HANDLES.has(handle)) {
    return {
      ok: false,
      code: "HANDLE_RESERVED",
      message: "@ID ini tidak tersedia untuk digunakan.",
    };
  }

  return { ok: true, handle };
}
