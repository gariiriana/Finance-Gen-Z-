import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(__dirname, "..");
const brandDir = resolve(webDir, "src/assets/brand");
const publicDir = resolve(webDir, "public");

const MONOGRAM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Finance Gen Z&amp;M">
  <rect width="512" height="512" rx="96" fill="#FBF8F4"/>
  <path d="M132 152h204L148 360h156l76-112" fill="none" stroke="#B3343A" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M332 246l56-34 10 64" fill="none" stroke="#B3343A" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

async function main(): Promise<void> {
  mkdirSync(brandDir, { recursive: true });
  mkdirSync(publicDir, { recursive: true });

  const sourcePath = resolve(brandDir, "logo-source.jpg");
  const { data, info } = await sharp(sourcePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bgR = 245;
  const bgG = 242;
  const bgB = 237;

  let minX = info.width;
  let minY = info.height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const idx = (y * info.width + x) * 4;
      const r = data[idx] ?? 255;
      const g = data[idx + 1] ?? 255;
      const b = data[idx + 2] ?? 255;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const chroma = maxC - minC;
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);

      const score = dist + chroma * 1.4;
      let alpha = 0;
      if (score > 42) {
        alpha = Math.min(255, Math.round(((score - 42) / 55) * 255));
      }

      if (alpha > 0 && alpha < 255) {
        const a = alpha / 255;
        data[idx] = Math.max(0, Math.min(255, Math.round((r - bgR * (1 - a)) / a)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round((g - bgG * (1 - a)) / a)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round((b - bgB * (1 - a)) / a)));
      }
      data[idx + 3] = alpha;

      if (alpha > 16) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  const pad = 16;
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const width = Math.min(info.width - left, maxX - minX + 1 + pad * 2);
  const height = Math.min(info.height - top, maxY - minY + 1 + pad * 2);

  const cropped = sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .extract({ left, top, width, height })
    .resize({ width: 640, withoutEnlargement: true });

  const lightInfo = await cropped
    .clone()
    .webp({ quality: 88, alphaQuality: 90 })
    .toFile(resolve(brandDir, "logo.webp"));

  const darkInfo = await cropped
    .clone()
    .modulate({ brightness: 1.15, saturation: 1.05 })
    .webp({ quality: 88, alphaQuality: 90 })
    .toFile(resolve(brandDir, "logo-dark.webp"));

  writeFileSync(resolve(brandDir, "icon-monogram.svg"), MONOGRAM_SVG, "utf8");
  writeFileSync(resolve(publicDir, "favicon.svg"), MONOGRAM_SVG, "utf8");

  const svgBuf = Buffer.from(MONOGRAM_SVG, "utf8");
  await sharp(svgBuf).resize(192, 192).png().toFile(resolve(publicDir, "icon-192.png"));
  await sharp(svgBuf).resize(512, 512).png().toFile(resolve(publicDir, "icon-512.png"));
  await sharp(svgBuf).resize(180, 180).png().toFile(resolve(publicDir, "apple-touch-icon.png"));

  console.log("Brand assets built:", {
    logoBytes: lightInfo.size,
    logoDarkBytes: darkInfo.size,
    crop: { left, top, width, height },
  });
}

void main();
