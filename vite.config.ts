import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = "http://127.0.0.1:8080";

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  // the page and the 3D engine are one screen: a second file would only wait for the first
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { proxy: { "/api": server, "/model": server, "/login": server } },
});
