import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

/**
 * Reads `API_URL` from the repository's root `.env`, so the development proxy follows the same
 * setting as the API. It defaults to the API's default address. The backoffice's development server
 * is reached under `BACKOFFICE_BASE_PATH`, so both apps share one origin as in production (0076).
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL("../..", import.meta.url)), "");
  const backofficePath = (env.BACKOFFICE_BASE_PATH || "/_backoffice/").replace(/\/$/, "");

  return {
    plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
    server: {
      proxy: {
        "/api": env.API_URL || "http://localhost:3000",
        "/mcp": env.API_URL || "http://localhost:3000",
        [backofficePath]: { target: "http://localhost:5174", ws: true },
      },
    },
  };
});
