import { defineConfig } from "vite";

// base "./" so the build runs from any sub-path (static hosting, IPFS, etc.)
export default defineConfig({
  base: "./",
  build: { target: "es2022", assetsInlineLimit: 0 },
});
