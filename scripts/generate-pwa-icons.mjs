// Generate the square PWA icons declared in public/manifest.json and
// precached by public/sw.js, from the brand artwork in public/icon.png
// (1536x1024, logo mark above the wordmark).
//
// Why build-time: the declared /icons/icon-192x192.png and
// /icons/icon-512x512.png files did not exist, so the service worker's
// caches.addAll() rejected and the offline shell never installed, and
// the manifest declared a 512x512 icon whose real size was 1536x1024.
// Generating from the single source artwork keeps manifest, service
// worker and files in agreement. Runs via prebuild/pretest; the PNGs
// are gitignored build artifacts.
import { mkdir } from "fs/promises";
import path from "path";
import sharp from "sharp";

const root = process.cwd();
const source = path.join(root, "public", "icon.png");
const outDir = path.join(root, "public", "icons");

// Square crop around the rounded-square logo mark, excluding the
// "Edu-Pilot" wordmark below it (source is 1536x1024).
const CROP = { left: 363, top: 6, width: 824, height: 824 };
const SIZES = [192, 512];

await mkdir(outDir, { recursive: true });
for (const size of SIZES) {
  const out = path.join(outDir, `icon-${size}x${size}.png`);
  await sharp(source)
    .extract(CROP)
    .flatten({ background: "#ffffff" })
    .resize(size, size)
    .png()
    .toFile(out);
  console.log(`generated ${path.relative(root, out)}`);
}
