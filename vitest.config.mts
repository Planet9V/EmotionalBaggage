import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const cliTargets = process.argv.slice(2).filter((a) => !a.startsWith("-") && a !== "run" && a !== "watch");
const pureUnitRun =
  process.env.VITEST_UNIT_ONLY === "1" ||
  (cliTargets.length > 0 && cliTargets.every((t) => t.startsWith("src/") || t.includes("/src/")));

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx", "src/**/*.test.ts", "src/**/*.test.tsx"],
    // tests/e2e is the Playwright browser suite (npm run test:e2e), not Vitest.
    exclude: [...configDefaults.exclude, "tests/e2e/**"],
    // Starts the real NetworkX planner (planner/) for the run; the plan API test talks to it.
    globalSetup: pureUnitRun ? [] : ["tests/plan/planner.setup.ts"],
    // Signs the default user in before each test file, so json() in tests/api/helpers.ts is authenticated.
    setupFiles: pureUnitRun ? [] : ["tests/auth/session.setup.ts"],
    // The API tests share one PostgreSQL database, so files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
