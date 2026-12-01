export interface JpegDimensions {
  width: number;
  height: number;
}

const MAX_DIMENSION = 4096;

function isSofMarker(markerByte: number): boolean {
  return (
    (markerByte >= 0xc0 && markerByte <= 0xc3) ||
    (markerByte >= 0xc5 && markerByte <= 0xc7) ||
    (markerByte >= 0xc9 && markerByte <= 0xcb) ||
    (markerByte >= 0xcd && markerByte <= 0xcf)
  );
}

/**
 * Validates JPEG SOI magic bytes (FF D8 FF) and parses SOF frame dimensions.
 * Throws if invalid or exceeding 4096x4096 px (PRD §9.3).
 */
export function inspectJpeg(bytes: Uint8Array): JpegDimensions {
  if (bytes.byteLength < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error("File harus berupa gambar JPEG yang valid.");
  }

  let offset = 2;
  while (offset + 3 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      throw new Error("Struktur header JPEG tidak valid.");
    }
    while (offset < bytes.byteLength && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.byteLength) break;

    const marker = bytes[offset] ?? 0;
    offset += 1;

    // Standalone markers without length field (TEM / RST0..7 / SOI / EOI)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      if (marker === 0xd9) break;
      continue;
    }
    if (marker === 0xda) {
      // SOS reached without SOF frame
      break;
    }

    if (offset + 1 >= bytes.byteLength) break;
    const segmentLength = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
    if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) {
      throw new Error("Segmen ukuran JPEG rusak.");
    }

    if (isSofMarker(marker)) {
      if (offset + 6 >= bytes.byteLength) {
        throw new Error("Header dimensi JPEG tidak lengkap.");
      }
      const height = ((bytes[offset + 3] ?? 0) << 8) | (bytes[offset + 4] ?? 0);
      const width = ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0);
      if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
        throw new Error("Dimensi gambar JPEG melebihi batas maksimal 4096 px.");
      }
      return { width, height };
    }

    offset += segmentLength;
  }

  throw new Error("Dimensi gambar JPEG tidak dapat dibaca.");
}
