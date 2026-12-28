import type { StorybookConfig } from "@storybook/experimental-nextjs-vite";

const config: StorybookConfig = {
  stories: ["../components/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-essentials", "@storybook/addon-interactions"],
  framework: {
    // Vite builder: @storybook/nextjs (webpack5) fails against
    // Next 14.2.3's compiled webpack ("reading 'tap'").
    name: "@storybook/experimental-nextjs-vite",
    options: {},
  },
};

export default config;
