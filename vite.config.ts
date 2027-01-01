import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths, so the built game works from any folder or web address.
  base: "./",
  build: {
    chunkSizeWarningLimit: 4000,
    // One script instead of a hundred small shader files.
    rolldownOptions: { output: { codeSplitting: false, entryFileNames: "game.js", assetFileNames: "[name][extname]" } },
  },
});
