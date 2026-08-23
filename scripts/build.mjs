import esbuild from "esbuild";
import { createVSIX } from "@vscode/vsce";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/extension.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile: "dist/extension.js",
  sourcemap: true,
  external: ["vscode"],
  minify: false,
  logLevel: "info",
});

await createVSIX({
  cwd: root,
  dependencies: false,
});
