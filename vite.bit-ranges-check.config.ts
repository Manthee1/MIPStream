/** @format */

import { defineConfig } from "vite";
import path from "path";

const __dirname = path.resolve();

/**
 * Minimal SSR build config for the bit-range algebra self-check: bundles only
 * the pure utility (no Vue / Konva / CSS pipeline) into a runnable Node
 * script. Used exclusively by `npm run bit-ranges:check`.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    ssr: "src/shared/utils/bit-ranges-smoke.ts",
    outDir: ".bit-ranges-check",
    minify: false,
    target: "node20",
  },
});