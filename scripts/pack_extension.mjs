// Builds the Chrome Web Store upload: store/aerra-translator-<version>.zip with manifest.json at the
// root and only what the extension runs (no tests, no dev page, no README).
//   node scripts/pack_extension.mjs
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Files under dir that belong in the store zip, as forward-slash paths relative to dir. */
export function storeFiles(dir) {
  const skip = (path) => /\.test\.[jt]s$/.test(path) || path === "dev-panel.html" || path === "README.md";
  const out = [];
  const walk = (folder) => {
    for (const name of readdirSync(folder)) {
      const full = join(folder, name);
      if (statSync(full).isDirectory()) walk(full);
      else {
        const rel = relative(dir, full).split(sep).join("/");
        if (!skip(rel)) out.push(rel);
      }
    }
  };
  walk(dir);
  return out.sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ext = fileURLToPath(new URL("../extension/", import.meta.url));
  const { version } = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
  const zip = fileURLToPath(new URL(`../store/aerra-translator-${version}.zip`, import.meta.url));
  rmSync(zip, { force: true });
  const files = storeFiles(ext);
  // Windows' own bsdtar writes zip with -a; Git Bash's GNU tar cannot.
  const tar = process.platform === "win32" ? "C:/Windows/System32/tar.exe" : "bsdtar";
  execFileSync(tar, ["-a", "-cf", zip, ...files], { cwd: ext, stdio: "inherit" });
  console.log(`${zip}\n${files.length} files: ${files.join(", ")}`);
}
