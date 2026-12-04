import { existsSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const devConfig = JSON.stringify({
  apiOrigin: "",
  serverName: "whorlytail.ailurid.app",
});

function devConfigPlugin(): Plugin {
  return {
    name: "whorlytail-dev-config",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "";
        const path = url.split("?")[0];
        if (path !== "/app/config.json") {
          next();
          return;
        }
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end(devConfig);
      });
    },
  };
}

export default defineConfig(({ command }) => {
  const shared = {
    base: "/app/",
    build: {
      outDir: "dist",
      emptyOutDir: true,
    },
    plugins: [devConfigPlugin()],
  };
  if (command === "build") return shared;
  const certPath = "tests/cert.pem";
  const keyPath = "tests/key.pem";
  if (!existsSync(certPath) || !existsSync(keyPath)) {
    throw new Error("Run npm run certificate before npm run dev");
  }
  return {
    ...shared,
    server: {
      host: "127.0.0.1",
      port: 5173,
      https: {
        cert: readFileSync(certPath),
        key: readFileSync(keyPath),
      },
      proxy: {
        "/rpc": { target: "https://127.0.0.1:8443", secure: false },
        "/query": { target: "https://127.0.0.1:8443", secure: false },
      },
    },
  };
});
