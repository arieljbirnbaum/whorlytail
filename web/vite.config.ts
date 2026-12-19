import { existsSync, readFileSync } from "node:fs";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";

function devConfig(): string {
  const apiOrigin = process.env.WHORLYTAIL_API_ORIGIN;
  const serverName = process.env.WHORLYTAIL_SERVER_NAME;
  if (typeof apiOrigin !== "string")
    throw new Error("WHORLYTAIL_API_ORIGIN is not set");
  if (typeof serverName !== "string" || serverName.length === 0)
    throw new Error("WHORLYTAIL_SERVER_NAME is not set");
  return JSON.stringify({ apiOrigin, serverName });
}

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
        res.end(devConfig());
      });
    },
  };
}

function webBase(): string {
  const value = process.env.WHORLYTAIL_WEB_BASE;
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("WHORLYTAIL_WEB_BASE is not set");
  }
  if (!value.startsWith("/") || !value.endsWith("/")) {
    throw new Error("WHORLYTAIL_WEB_BASE must start and end with /");
  }
  return value;
}

export default defineConfig(({ command }) => {
  const shared = {
    base: webBase(),
    build: {
      outDir: "dist",
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks(id: string): string | undefined {
            const normalized = id.replaceAll("\\", "/");
            const pixiLib = "/node_modules/pixi.js/lib/";
            const pixiAt = normalized.indexOf(pixiLib);
            if (pixiAt !== -1) {
              const rest = normalized.slice(pixiAt + pixiLib.length);
              const slash = rest.indexOf("/");
              const group = slash === -1 ? "index" : rest.slice(0, slash);
              return `pixi-${group}`;
            }
            if (
              normalized.includes("/node_modules/pixi.js/") ||
              normalized.includes("/node_modules/@pixi/")
            ) {
              return "pixi";
            }
            return undefined;
          },
        },
      },
    },
    plugins: [vue(), devConfigPlugin()],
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
