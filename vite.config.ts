import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  // The server bundle runs in plain Node, where a CommonJS dependency that is
  // left external can only be imported through its default export — named
  // imports then fail at startup (`jalaali-js` did). Bundle every dependency
  // except the React runtime and the native SQLite driver, which must stay
  // external (React to avoid two copies, better-sqlite3 because it ships a
  // compiled addon Vite cannot inline).
  ssr: {
    noExternal: /^(?!react(?:-dom|\/|$)|react-router$|better-sqlite3$)/,
  },
  resolve: {
    alias: {
      "~": fileURLToPath(new URL("./app", import.meta.url)),
    },
  },
});
