import { defineConfig, lazyPlugins } from "vite-plus";
import solid from "vite-plugin-solid";

export default defineConfig({
  base: "./",
  build: { manifest: true },
  plugins: lazyPlugins(() => [solid()]),
});
