import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const DEFAULT_BASE_PATH = "/_backoffice/";

/**
 * Serves the backoffice under `BACKOFFICE_BASE_PATH`, `/_backoffice/` by default (decision 0076).
 * In development the platform's server proxies that path here, so both apps share one origin. Its
 * own `/api` proxy reads `API_URL` from the repository's root `.env`, as the platform does.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL("../..", import.meta.url)), "");

  return {
    base: env.BACKOFFICE_BASE_PATH || DEFAULT_BASE_PATH,
    plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
    server: {
      port: 5174,
      strictPort: true,
      proxy: { "/api": env.API_URL || "http://localhost:3000" },
    },
  };
});
