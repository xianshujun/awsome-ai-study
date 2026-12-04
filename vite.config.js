import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  base: command === "build" ? "/awsome-ai-study/" : "/",
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
  },
}));
