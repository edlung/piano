import { defineConfig } from "vite";

/**
 * Emit the list the service worker precaches (D8).
 *
 * The worker must not guess which files the build produced — hashed asset
 * names change on every build, and the previous worker precached a hardcoded
 * list that went stale and 404'd.  The build writes the list instead.
 */
function precacheManifest() {
  return {
    name: "piano-precache-manifest",
    apply: "build",
    generateBundle(_options, bundle) {
      // The navigation and the shell, then every emitted asset the shell
      // needs.  Source maps, the build's own manifests and the sample pack
      // (which lives in the public directory, not the bundle) stay out.
      const files = ["/", "/index.html"];
      for (const fileName of Object.keys(bundle)) {
        if (!/\.(js|css|html|json|webp|svg)$/.test(fileName)) {
          continue;
        }
        if (fileName.endsWith(".map") || fileName.includes(".vite/") || fileName === "precache-manifest.json") {
          continue;
        }
        const path = `/${fileName}`;
        if (!files.includes(path)) {
          files.push(path);
        }
      }
      this.emitFile({
        type: "asset",
        fileName: "precache-manifest.json",
        source: `${JSON.stringify({ version: new Date().toISOString(), files }, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  plugins: [precacheManifest()],
  root: "apps/web",
  publicDir: "assets",
  build: {
    outDir: "../../storage/static",
    manifest: true,
    emptyOutDir: true,
    sourcemap: true,
    target: "es2022",
    rollupOptions: {
      input: "apps/web/index.html",
    },
  },
  server: {
    port: 5173,
    host: "0.0.0.0",
    strictPort: false,
    open: false,
    // Proxy API calls to FastAPI backend during development
    proxy: {
      "/api": {
        target: "http://localhost:4173",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:4173",
        ws: true,
      },
    },
  },
});
