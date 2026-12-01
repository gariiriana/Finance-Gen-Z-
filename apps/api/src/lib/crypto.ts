const textEncoder = new TextEncoder();

export interface EncryptedBlobPayload {
  keyVersion: string;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export interface ReceiptKeyring {
  activeVersion: string;
  keys: Map<string, CryptoKey>;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("Encryption key must be a 64-character hex string (32 bytes)");
  }
  const out = new Uint8Array(new ArrayBuffer(32));
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function parseReceiptKeyring(
  keysConfig: string,
  activeVersion: string,
): Promise<ReceiptKeyring> {
  const keys = new Map<string, CryptoKey>();
  const entries = keysConfig
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  for (const entry of entries) {
    const colonIdx = entry.indexOf(":");
    if (colonIdx <= 0) {
      throw new Error("Invalid RECEIPT_ENC_KEYS entry format; expected version:hex");
    }
    const version = entry.slice(0, colonIdx).trim();
    const hexKey = entry.slice(colonIdx + 1).trim();
    const rawKey = hexToBytes(hexKey);
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      rawKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    keys.set(version, cryptoKey);
  }

  if (!keys.has(activeVersion)) {
    throw new Error(`Active encryption key version "${activeVersion}" not found in keyring`);
  }

  return { activeVersion, keys };
}

export function buildReceiptAad(uid: string, receiptId: string, variant: "full" | "thumb"): string {
  return `${uid}|${receiptId}|${variant}`;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  const view = new Uint8Array(digest);
  let hex = "";
  for (const b of view) {
    hex += b.toString(16).padStart(2, "0");
  }
  return hex;
}

export async function encryptReceiptBinary(
  keyring: ReceiptKeyring,
  aad: string,
  plaintext: Uint8Array,
): Promise<EncryptedBlobPayload> {
  const key = keyring.keys.get(keyring.activeVersion);
  if (!key) {
    throw new Error(`Missing active key for version "${keyring.activeVersion}"`);
  }

  const nonce = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(nonce);

  const encryptedBuffer = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: nonce,
      additionalData: textEncoder.encode(aad),
    },
    key,
    new Uint8Array(plaintext),
  );

  return {
    keyVersion: keyring.activeVersion,
    nonce,
    ciphertext: new Uint8Array(encryptedBuffer),
  };
}

export async function decryptReceiptBinary(
  keyring: ReceiptKeyring,
  keyVersion: string,
  aad: string,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
): Promise<Uint8Array> {
  const key = keyring.keys.get(keyVersion);
  if (!key) {
    throw new Error(`Encryption key version "${keyVersion}" unavailable for decryption`);
  }

  const decryptedBuffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: new Uint8Array(nonce),
      additionalData: textEncoder.encode(aad),
    },
    key,
    new Uint8Array(ciphertext),
  );

  return new Uint8Array(decryptedBuffer);
}
