import { context, build } from "esbuild";
import { cp, mkdir, writeFile } from "node:fs/promises";

const watch = process.argv.includes("--watch");
const outDir = "dist";
const srcOut = `${outDir}/src`;

await mkdir(srcOut, { recursive: true });

// Copy static assets (manifest, icons) into dist so the unpacked extension
// can be loaded straight from there.
await cp("manifest.json", `${outDir}/manifest.json`);
await cp("public/icons", `${outDir}/icons`, { recursive: true });

const opts = {
  entryPoints: ["src/content.tsx", "src/background.ts"],
  bundle: true,
  outdir: srcOut,
  format: "iife",
  target: ["chrome120"],
  jsx: "automatic",
  jsxImportSource: "preact",
  sourcemap: true,
  logLevel: "info",
  legalComments: "none",
};

if (watch) {
  const ctx = await context(opts);
  await ctx.watch();
  console.log("watching...");
} else {
  await build(opts);
  await writeFile(`${outDir}/.built-at`, new Date().toISOString());
  console.log("done");
}
