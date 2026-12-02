import { defineConfig } from "vitest/config";

// `?raw` es una convención de Vite: los fixtures .ics se importan como texto
// igual que los CSV de aerolíneas que ya usa la app.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{js,jsx}", "supabase/**/__tests__/**/*.test.js"],
  },
});
