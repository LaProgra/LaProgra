import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      output: {
        // pdfjs se descarga solo cuando alguien importa un PDF de Vueling;
        // separarlo evita que viaje en el chunk que carga toda la app.
        manualChunks: {
          "vendor-pdfjs": ["pdfjs-dist"],
        },
      },
    },
  },
});
