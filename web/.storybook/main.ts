import type { StorybookConfig } from "@storybook/vue3-vite";

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.ts"],
  framework: {
    name: "@storybook/vue3-vite",
    options: {
      docgen: "vue-component-meta",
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
