const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Generates a Crockford Base32 26-char ULID using WebCrypto randomness.
 */
export function createUlid(timestampMs: number = Date.now()): string {
  let time = Math.max(0, Math.floor(timestampMs));
  const timeChars = new Array<string>(10);
  for (let i = 9; i >= 0; i -= 1) {
    timeChars[i] = CROCKFORD[time % 32] ?? "0";
    time = Math.floor(time / 32);
  }

  const randomBytes = new Uint8Array(10);
  crypto.getRandomValues(randomBytes);

  let randChars = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of randomBytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      randChars += CROCKFORD[(buffer >>> bits) & 31] ?? "0";
    }
  }

  return `${timeChars.join("")}${randChars.slice(0, 16)}`;
}

export function isValidUlid(value: string): boolean {
  return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(value);
}
