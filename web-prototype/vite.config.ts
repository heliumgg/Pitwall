import { defineConfig } from "vite";

export default defineConfig({
  // Local dev and `npm run build` stay relative. GitHub Actions sets VITE_BASE=/Pitwall/.
  base: process.env.VITE_BASE || "./",
  server: {
    host: "0.0.0.0",
    port: 8734,
    strictPort: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 8734,
    strictPort: true,
  },
});
