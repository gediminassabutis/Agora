/// <reference types="vitest/config" />
import { defineConfig } from "vite";

// Relative base so the build works on GitHub Pages under /agora/ or any sub-path.
export default defineConfig({
  base: "./",
  // Some tests run whole economies for years; give them room on slow machines.
  test: { testTimeout: 30000 },
});
