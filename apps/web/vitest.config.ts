import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Same as tsconfig's "@/*" path.
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    // Database tests need a running local Supabase: `npm run test:integration`.
    exclude: ["tests/integration/**", "node_modules/**"],
    environment: "node",
  },
});
