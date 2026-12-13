// Regenerate the favicon and install icons from the selected logo with FFmpeg.
//   node scripts/make_icons.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const logo = fileURLToPath(new URL("../docs/translator-logo-outline.png", import.meta.url));
const dir = new URL("../public/icons/", import.meta.url);
mkdirSync(dir, { recursive: true });

function saveIcon(filename, filter, pixelFormat, folder = dir) {
  const output = fileURLToPath(new URL(filename, folder));
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y", "-i", logo,
    "-filter_complex", filter, "-pix_fmt", pixelFormat, "-compression_level", "9", "-pred", "mixed",
    "-frames:v", "1", "-update", "1", output,
  ], { stdio: "inherit" });
}

// Trim only transparent side padding and fit the wide mark inside a square.
const transparentMark = "crop=1312:1024,pad=1312:1312:0:144:color=black@0";
saveIcon("favicon-32.png", `${transparentMark},scale=32:32:flags=lanczos`, "rgba");
saveIcon("logo-64.png", `${transparentMark},scale=64:64:flags=lanczos`, "rgba");

const installIcons = [
  ["icon-192.png", 192, 192],
  ["icon-512.png", 512, 512],
  // Keep the entire mark inside the maskable safe zone.
  ["maskable-512.png", 512, 408],
];

for (const [filename, size, logoWidth] of installIcons) {
  const tile = `color=white:size=${size}x${size}[tile]`;
  const mark = `[0:v]scale=${logoWidth}:-2:flags=lanczos[mark]`;
  const overlay = "[tile][mark]overlay=(W-w)/2:(H-h)/2:format=rgb";
  saveIcon(filename, `${tile};${mark};${overlay}`, "rgb24");
}

// Chrome extension icons (extension/icons): the transparent mark, like the favicon.
const extDir = new URL("../extension/icons/", import.meta.url);
mkdirSync(extDir, { recursive: true });
for (const size of [16, 32, 48]) {
  saveIcon(`icon-${size}.png`, `${transparentMark},scale=${size}:${size}:flags=lanczos`, "rgba", extDir);
}
// Chrome Web Store: 96x96 artwork inside 16 px of transparent padding.
saveIcon("icon-128.png", `${transparentMark},scale=96:96:flags=lanczos,pad=128:128:16:16:color=black@0`, "rgba", extDir);
