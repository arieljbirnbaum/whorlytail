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

function storybookLaunch(): boolean {
  if (process.env.STORYBOOK === "1" || process.env.STORYBOOK === "true") {
    return true;
  }
  return process.argv.some((value) => value.includes("storybook"));
}

export default defineConfig(({ command }) => {
  if (storybookLaunch()) {
    return {
      base: "/",
      plugins: [vue()],
    };
  }
  const shared = {
    base: webBase(),
    build: {
      outDir: "dist",
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "pixi-accessibility",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]accessibility[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-advanced-blend-modes",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]advanced-blend-modes[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-app",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]app[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-assets",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]assets[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-compressed-textures",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]compressed-textures[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-culling",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]culling[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-dom",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]dom[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-environment-browser",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]environment-browser[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-environment-webworker",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]environment-webworker[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-filters",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/]filters[\\/]/,
                priority: 20,
              },
              {
                name: "pixi-index",
                test: /node_modules[\\/]pixi\.js[\\/]lib[\\/][^\\/]+$/,
                priority: 20,
              },
              {
                name: "pixi",
                test: /node_modules[\\/](pixi\.js|@pixi)[\\/]/,
                priority: 10,
              },
              {
                name: "vendor-vue",
                test: /node_modules[\\/](@vue|vue)[\\/]/,
                priority: 8,
              },
              {
                name: "vendor-editor",
                test: /node_modules[\\/](@tiptap|prosemirror-[^\\/]+)[\\/]/,
                priority: 8,
              },
              {
                name: "vendor-zod",
                test: /node_modules[\\/]zod[\\/]/,
                priority: 8,
              },
              {
                name: "vendor",
                test: /node_modules[\\/]/,
                priority: 5,
              },
            ],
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
