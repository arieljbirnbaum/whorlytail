import type { StorybookConfig } from "@storybook/vue3-vite";

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.ts"],
  staticDirs: ["../assets"],
  framework: {
    name: "@storybook/vue3-vite",
    options: {
      docgen: false,
    },
  },
  async viteFinal(viteConfig) {
    viteConfig.base = "/";
    viteConfig.build = {
      ...viteConfig.build,
      chunkSizeWarningLimit: 2000,
    };
    return viteConfig;
  },
};

export default config;
