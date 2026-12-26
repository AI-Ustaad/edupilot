// PWA shell assets must actually exist at the paths the manifest and the
// service worker precache list declare, with the declared dimensions.
// Regression guard: sw.js precached /icons/icon-192x192.png and
// /icons/icon-512x512.png which did not exist, so caches.addAll()
// rejected and the offline shell never installed; the manifest also
// declared a 512x512 icon whose real size was 1536x1024.
import * as fs from "fs";
import * as path from "path";

const publicDir = path.join(process.cwd(), "public");

function pngSize(file: string): { width: number; height: number } {
  const buf = fs.readFileSync(file);
  // PNG IHDR: width/height are big-endian uint32 at bytes 16..24.
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe("PWA manifest + service worker assets", () => {
  it("every manifest icon exists with its declared square size", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(publicDir, "manifest.json"), "utf8")
    );
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) {
      const file = path.join(publicDir, icon.src.replace(/^\//, ""));
      expect(fs.existsSync(file)).toBe(true);
      const [w, h] = String(icon.sizes).split("x").map(Number);
      expect(pngSize(file)).toEqual({ width: w, height: h });
    }
  });

  it("every static path precached by sw.js exists in public/", () => {
    const sw = fs.readFileSync(path.join(publicDir, "sw.js"), "utf8");
    const shellMatch = sw.match(/const SHELL = \[([^\]]+)\]/);
    expect(shellMatch).not.toBeNull();
    const entries = [...shellMatch![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const staticEntries = entries.filter((e) => /\.[a-z0-9]+$/i.test(e));
    expect(staticEntries.length).toBeGreaterThan(0);
    for (const entry of staticEntries) {
      const file = path.join(publicDir, entry.replace(/^\//, ""));
      expect(fs.existsSync(file)).toBe(true);
    }
  });
});
