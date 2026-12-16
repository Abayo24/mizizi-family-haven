import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

// Plugin order matters: TanStack Start must run before the React plugin.
// Never set ssr.external or resolve.external: a Cloudflare Worker has no runtime
// module resolution, so the build would fail.
export default defineConfig(({ command }) => ({
  server: { host: "::", port: 8080 },
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      // src/server.ts wraps TanStack Start's server entry with the SSR error page.
      server: { entry: "server" },
      importProtection: {
        behavior: "error",
        client: { files: ["**/server/**"], specifiers: ["server-only"] },
      },
    }),
    // Nitro packages the production server. Cloudflare Workers by default;
    // set NITRO_PRESET (for example node-server) to target another host.
    ...(command === "build"
      ? [
          nitro({
            defaultPreset: "cloudflare-module",
            cloudflare: {
              nodeCompat: true,
              deployConfig: true,
              wrangler: { name: "mizizi-family-haven" },
            },
          }),
        ]
      : []),
    viteReact(),
  ],
}));
