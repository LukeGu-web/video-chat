import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [
    reactRouter(),
    tsconfigPaths(),
  ],
  ssr: {
    // three >= 0.187 ships a CJS entry that require()s an ES module, which the
    // Vercel Node runtime cannot load. Bundle three and its consumers into the
    // SSR output so nothing resolves three.cjs at runtime.
    // zustand is bundled too so @react-three/fiber (v8) resolves its own nested copy.
    noExternal: [/^three($|\/)/, /^@react-three\//, /^@pixiv\/three-vrm/, /^zustand($|\/)/],
  },
  optimizeDeps: {
    // Scan the app up front. Otherwise Vite finds dependencies during the first page load,
    // re-optimizes mid-load, and the page briefly runs two copies of React (invalid hook call).
    entries: ["app/entry.client.tsx", "app/root.tsx", "app/routes/**/*.tsx"],
  },
  server: {
    host: '0.0.0.0',
    port: 5174,
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'development'),
    'process.env.SHOW_TEST_COMPONENTS': JSON.stringify(process.env.SHOW_TEST_COMPONENTS || 'false'),
  },
});
