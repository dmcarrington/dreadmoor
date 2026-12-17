import { defineConfig } from "vite";

// base "./" so the build runs from any sub-path (static hosting, IPFS, etc.)
// DREADMOOR_API=http://localhost:8787 proxies /api to a local score server
// (scripts/dev-api.ts) during `npm run dev`.
export default defineConfig({
  base: "./",
  build: { target: "es2022", assetsInlineLimit: 0 },
  server: process.env.DREADMOOR_API
    ? { proxy: { "/api": { target: process.env.DREADMOOR_API, changeOrigin: false } } } // keep Host for NIP-98 url checks
    : {},
});
