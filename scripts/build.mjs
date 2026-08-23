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

// The webview client is bundled separately: browser target, no Node builtins,
// loaded by the panel through `asWebviewUri`.
await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/views/dashboard/webview/main.ts"],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2021",
  outfile: "dist/webview/dashboard.js",
  sourcemap: true,
  minify: false,
  logLevel: "info",
});

await createVSIX({
  cwd: root,
  dependencies: false,
});
