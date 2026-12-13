import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "missing-glb-404",
      configureServer(server) {
        server.middlewares.use("/bridge/kenney", (_req, res) => {
          res.statusCode = 404;
          res.end("Not found");
        });
      },
    },
  ],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
});
