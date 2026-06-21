import { defineConfig } from "vite";

export default defineConfig({
  root: "apps/web",
  publicDir: "assets",
  build: {
    outDir: "../../storage/static",
    emptyOutDir: true,
    sourcemap: true,
    target: "es2022",
    rollupOptions: {
      input: "apps/web/index.html",
    },
  },
  server: {
    port: 5173,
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
