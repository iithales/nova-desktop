import { defineConfig } from "vite"
import vue from "@vitejs/plugin-vue"

export default defineConfig({
  plugins: [vue()],
  clearScreen: false,
  resolve: { dedupe: ["vue", "three"] },
  server: {
    host: process.env.TAURI_DEV_HOST || "127.0.0.1",
    port: 1430,
    strictPort: true,
  },
  build: { target: "es2022" },
})
