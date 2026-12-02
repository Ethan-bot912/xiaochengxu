// Client bundle for the standalone build.
//
// Same production Bun.build() configuration the SDK's `buildClient()` used
// (HTML entrypoint, outdir `client/dist`, NODE_ENV forced to "production",
// `assets/[name]-[hash].[ext]` naming, tailwind plugin), re-implemented
// locally so the project builds without `@hatch/space-sdk`.
//
// Run from the project root: `bun run build` (or `bun ./client/build.mjs`).

import { copyFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindPlugin from "bun-plugin-tailwind";

const CLIENT_DIR = join(fileURLToPath(import.meta.url), "..");
const ENTRY = join(CLIENT_DIR, "index.html");
const OUTDIR = join(CLIENT_DIR, "dist");

await rm(OUTDIR, { force: true, recursive: true });

const result = await Bun.build({
  entrypoints: [ENTRY],
  outdir: OUTDIR,
  minify: true,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  naming: {
    asset: "assets/[name]-[hash].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    entry: "[name].[ext]",
  },
  plugins: [tailwindPlugin],
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  throw new Error("client build failed; see logged diagnostics");
}

// Bun writes imported assets to `naming.asset` (`assets/<name>-<hash>.<ext>`)
// but emits the JS/CSS import URL as a bare `./<name>-<hash>.<ext>` — without
// the `assets/` directory prefix. The browser then resolves it against the
// document base and requests `/<file>`, which 404s. Re-prefix only the bare
// imported-asset URLs to `./assets/...`. This is idempotent
// (`./assets/<f>` does not contain `./<f>`) and never rewrites chunk refs.
const assetFiles = result.outputs
  .filter((output) => output.kind === "asset")
  .map((output) => basename(output.path));

for (const output of result.outputs) {
  if (!/\.(js|css|html)$/.test(output.path)) {
    continue;
  }
  let text = await output.text();
  let changed = false;
  for (const name of assetFiles) {
    const bare = `./${name}`;
    if (text.includes(bare)) {
      text = text.split(bare).join(`./assets/${name}`);
      changed = true;
    }
  }
  if (changed) {
    await Bun.write(output.path, text);
  }
}

const bodyFontLicense = "Xiaochengxu-Round-OFL.txt";
await copyFile(join(CLIENT_DIR, "src/assets/fonts", bodyFontLicense), join(OUTDIR, "assets", bodyFontLicense));

console.log(`client built -> ${OUTDIR}`);
