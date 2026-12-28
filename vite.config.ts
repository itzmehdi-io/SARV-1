import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  plugins: [tailwindcss(), reactRouter()],
  // The production server bundle runs in plain Node, where a CommonJS
  // dependency left external can only be imported through its default export —
  // named imports then fail at startup (`jalaali-js` did). So `build` inlines
  // every dependency except the React runtime (two copies would break
  // hydration) and better-sqlite3 (a compiled addon Vite cannot inline).
  //
  // Dev must not do the same: Vite's dev SSR runner has no CommonJS `module`
  // binding, so inlining `jalaali-js` there throws `module is not defined`.
  // Dev leaves dependencies external and Node loads them as CommonJS.

    server: {
    host: "0.0.0.0",
    port: 5173,
  },
  ssr:
    command === "build"
      ? { noExternal: /^(?!react(?:-dom|\/|$)|react-router$|better-sqlite3$)/ }
      : undefined,
  resolve: {
    alias: {
      "~": fileURLToPath(new URL("./app", import.meta.url)),
    },
  },
}));
