import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Of the developer's .env, tests get the database address only: CI has none of the app's settings,
// so a test that needs one sets it itself.
const dotenv: Record<string, string> = {};
config({ processEnv: dotenv, quiet: true });
for (const name of ["DATABASE_URL", "TEST_DATABASE_URL"]) {
  if (dotenv[name]) process.env[name] ??= dotenv[name];
}

// Workers inherit this; test/integration/setup.ts then repoints DATABASE_URL per file.
process.env.TEST_DATABASE_URL ??= process.env.DATABASE_URL;

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path("./src"),
      // `server-only` throws outside a React Server bundle; tests call server code directly.
      "server-only": path("./test/empty.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.int.test.ts"],
          // Unit tests have no database; an accidental import of src/db fails loudly
          // instead of reaching the developer's dev database.
          env: { DATABASE_URL: "postgres://unit-tests-have-no-database.invalid/none" },
        },
      },
      {
        // What holds the build and deploy setup together: scripts, the workflow, repeated facts.
        extends: true,
        test: { name: "repo", include: ["test/repo/**/*.test.ts"] },
      },
      {
        // Server code against a real Postgres: one fresh, migrated database per test file.
        extends: true,
        test: {
          name: "integration",
          include: ["src/**/*.int.test.ts"],
          globalSetup: ["./test/integration/global-setup.ts"],
          setupFiles: ["./test/integration/setup.ts"],
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
