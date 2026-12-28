import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const webRoot = path.dirname(fileURLToPath(import.meta.url));
const previewSources = path.resolve(webRoot, "src/preview");
const PREVIEW_MODE = "pull-request-preview";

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

/** Fails a build that would ship simulated data outside a preview. */
function forbidPreviewSources(): Plugin {
  return {
    name: "whorlytail-forbid-preview-sources",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        const leaked =
          output.type === "chunk"
            ? output.moduleIds.find((id) => id.startsWith(previewSources))
            : undefined;
        if (leaked !== undefined) {
          this.error(`${leaked} belongs only in a pull request preview`);
        }
      }
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const isPreview = mode === PREVIEW_MODE;
  return {
    base: isPreview ? "/" : webBase(command),
    define: { __SIMULATED_SERVER__: JSON.stringify(isPreview) },
    plugins: [react(), ...(isPreview ? [] : [forbidPreviewSources()])],
    server: {
      fs: {
        allow: [webRoot, path.resolve(webRoot, "..")],
      },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "english-common-words",
                test: /@zxcvbn-ts[\\/]language-en[\\/].*commonWords\.json/,
              },
              {
                name: "english-last-names",
                test: /@zxcvbn-ts[\\/]language-en[\\/].*lastnames\.json/,
              },
              {
                name: "english-words",
                test: /@zxcvbn-ts[\\/]language-en[\\/]/,
              },
              {
                name: "vendor",
                test: /node_modules[\\/](?!@zxcvbn-ts|fastest-levenshtein)/,
              },
            ],
          },
        },
      },
    },
  };
});
