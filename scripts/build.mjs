import { build, context } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const watchMode = process.argv.includes("--watch");
const production = process.env.NODE_ENV === "production";

const entryPoints = [
  path.join(projectRoot, "src/background.js"),
  path.join(projectRoot, "src/content.js"),
  path.join(projectRoot, "src/sidebar.js"),
  path.join(projectRoot, "src/options.js")
];

const buildOptions = {
  entryPoints,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120"],
  outdir: projectRoot,
  entryNames: "[name]",
  legalComments: "none",
  sourcemap: production ? false : "linked",
  logLevel: "info"
};

if (watchMode) {
  const ctx = await context(buildOptions);
  await ctx.watch();
  console.log("[build] Watching for changes...");
} else {
  await build(buildOptions);
}
