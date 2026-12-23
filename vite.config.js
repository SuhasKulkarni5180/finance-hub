import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

if (process.env.VERCEL) {
  for (const name of ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"]) {
    if (!process.env[name]?.trim()) throw new Error(`Missing Vercel environment variable: ${name}`);
  }
}

export default defineConfig({
  base: "/",
  publicDir: "public",
  plugins: [{
    name: "version-service-worker-cache",
    apply: "build",
    writeBundle({ dir }) {
      const workerPath = join(dir, "service-worker.js");
      const worker = readFileSync(workerPath, "utf8");
      const hash = createHash("sha256").update(worker);
      for (const file of [
        "index.html", "assets/app.js", "assets/styles.css", "manifest.webmanifest",
        "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png"
      ]) {
        hash.update(file).update(readFileSync(join(dir, file)));
      }
      const versionedWorker = worker.replace("__BUILD_ID__", hash.digest("hex").slice(0, 16));
      if (versionedWorker === worker) throw new Error("Service worker cache version placeholder is missing.");
      writeFileSync(workerPath, versionedWorker);
    }
  }],
  build: {
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        entryFileNames: "assets/app.js",
        assetFileNames(assetInfo) {
          if (assetInfo.name?.endsWith(".css")) return "assets/styles.css";
          return "assets/[name][extname]";
        }
      }
    }
  }
});
