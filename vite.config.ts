import { startupMask } from "./pipeline/startupMask.mjs";
import { defineConfig } from "vite";

// The live site has the Design System at the same address. Copies served from here read it from there.
const proxy = {
  "/design-system": {
    target: process.env.DESIGN_SYSTEM_ORIGIN || "https://town-of-provincetown.github.io",
    changeOrigin: true,
  },
};

export default defineConfig({
  base: "./",
  define: { __MHW_MASK__: JSON.stringify([startupMask("town"), startupMask("core")]) },
  server: { proxy },
  preview: { proxy },
  build: {
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
