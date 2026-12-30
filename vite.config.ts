import { startupMask } from "./pipeline/startupMask.mjs";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  define: { __MHW_MASK__: JSON.stringify([startupMask("town"), startupMask("core")]) },
  build: {
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
