import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import { quasar, transformAssetUrls } from "@quasar/vite-plugin";
import jsconfigPaths from "vite-jsconfig-paths";

// https://vitejs.dev/config/
export default defineConfig({
  build: {
    target: "esnext",
  },
  optimizeDeps: {
    esbuildOptions: {
      target: "esnext",
    },
  },
  test: {
    environment: "happy-dom",
    setupFiles: "test/vitest/setup-file.js",
    // bc-ur's CommonJS build (its "main") requires cborg, which ships ESM
    // only: use bc-ur's ES module build so animated QR codes can be tested.
    alias: {
      "@gandlaf21/bc-ur": "@gandlaf21/bc-ur/dist/lib/es6/index.js",
    },
    include: [
      // Matches vitest tests in any subfolder of 'src' or into 'test/vitest/__tests__'
      // Matches all files with extension 'js', 'jsx', 'ts' and 'tsx'
      "src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}",
      "test/vitest/__tests__/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}",
    ],
    // `npm run test:coverage`: line coverage of the app's own code.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{js,ts,vue}"],
      exclude: ["src/**/__tests__/**", "src/i18n/**", "**/*.d.ts"],
      reporter: ["text-summary", "json-summary"],
      reportsDirectory: "coverage",
      // Floor for line coverage; raised as tests are added (goal: 90%).
      // CI also fails a pull request that drops below main's coverage.
      thresholds: { lines: 90.5 },
    },
  },
  plugins: [
    vue({
      template: { transformAssetUrls },
    }),
    quasar({
      sassVariables: "src/quasar-variables.scss",
    }),
    jsconfigPaths(),
  ],
});
