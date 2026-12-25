import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const webRoot = path.dirname(fileURLToPath(import.meta.url));

function webBase(command: "serve" | "build"): string {
  const value = process.env.WHORLYTAIL_WEB_BASE;
  if (typeof value === "string" && value.length > 0) {
    if (!value.startsWith("/") || !value.endsWith("/")) {
      throw new Error("WHORLYTAIL_WEB_BASE must start and end with /");
    }
    return value;
  }
  if (command === "build") {
    throw new Error("WHORLYTAIL_WEB_BASE is not set");
  }
  return "/";
}

export default defineConfig(({ command }) => ({
  base: webBase(command),
  plugins: [react()],
  server: {
    fs: {
      allow: [webRoot, path.resolve(webRoot, "..")],
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
}));
