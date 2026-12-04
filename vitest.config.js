import { defineConfig } from "vitest/config";

// `?raw` es una convención de Vite: los fixtures .ics se importan como texto
// igual que los CSV de aerolíneas que ya usa la app.
export default defineConfig({
  // La app se compila con el runtime automático de JSX (los componentes no
  // importan React). Sin esto, esbuild usa el clásico y renderizar cualquier
  // pantalla desde un test falla con "React is not defined".
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["src/**/*.test.{js,jsx}", "supabase/**/__tests__/**/*.test.js"],
  },
});
