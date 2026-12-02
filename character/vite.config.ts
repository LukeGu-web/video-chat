import { vitePlugin as remix } from "@remix-run/dev";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { vercelPreset } from "@vercel/remix/vite";

declare module "@remix-run/node" {
  interface Future {
    v3_singleFetch: true;
  }
}

export default defineConfig({
  plugins: [
    remix({
      presets: [vercelPreset()],
      future: {
        v3_fetcherPersist: true,
        v3_relativeSplatPath: true,
        v3_throwAbortReason: true,
        v3_singleFetch: true,
        v3_lazyRouteDiscovery: true,
      },
    }),
    tsconfigPaths(),
  ],
  ssr: {
    // three >= 0.187 ships a CJS entry that require()s an ES module, which the
    // Vercel Node runtime cannot load. Bundle three and its consumers into the
    // SSR output so nothing resolves three.cjs at runtime.
    // zustand is bundled too so @react-three/fiber (v8) resolves its own nested copy.
    noExternal: [/^three($|\/)/, /^@react-three\//, /^@pixiv\/three-vrm/, /^zustand($|\/)/],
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
