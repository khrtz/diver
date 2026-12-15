// @ts-nocheck
import { defineConfig } from "vite";
import fs from "node:fs";
import path from "node:path";

const root = __dirname;
const extensionDir = path.resolve(root, "extension");

function manifestPlugin() {
  return {
    name: "diver-extension-manifest",
    generateBundle() {
      const manifestPath = path.join(extensionDir, "manifest.json");
      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: fs.readFileSync(manifestPath, "utf8"),
      });

      for (const size of ["32x32", "64x64", "128x128"]) {
        const iconPath = path.join(root, "src-tauri", "icons", `${size}.png`);
        this.emitFile({
          type: "asset",
          fileName: `icons/${size}.png`,
          source: fs.readFileSync(iconPath),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [manifestPlugin()],
  build: {
    outDir: path.join(extensionDir, "dist"),
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        background: path.join(extensionDir, "src/background.ts"),
        content: path.join(extensionDir, "src/content.ts"),
      },
      output: {
        entryFileNames: "src/[name].js",
        chunkFileNames: "src/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
});
