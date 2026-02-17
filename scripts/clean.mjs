import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

const generatedArtifacts = [
  "background.js.map",
  "content.js.map",
  "sidebar.js.map",
  "options.js.map"
];

await Promise.all(
  generatedArtifacts.map((fileName) => fs.rm(path.join(projectRoot, fileName), { force: true }))
);

console.log("[clean] Removed generated sourcemaps.");
