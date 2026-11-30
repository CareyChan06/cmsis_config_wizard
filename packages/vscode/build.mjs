import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const watch = process.argv.includes("--watch");

const options = {
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node20",
  sourcemap: true,
  external: ["vscode"],
  // The core is pure TypeScript with no runtime dependency; bundling it keeps the
  // VSIX self-contained without publishing the workspace package.
  alias: { "@cmsis-wizard/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)) },
  logLevel: "info",
};

if (watch) {
  const { context } = await import("esbuild");
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
}
