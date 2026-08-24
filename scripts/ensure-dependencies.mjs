import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { exit, platform, stdout } from "node:process";
import { fileURLToPath, URL } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const dependencySections = ["dependencies", "devDependencies", "optionalDependencies"];
const dependencyNames = [
  ...new Set(dependencySections.flatMap((section) => Object.keys(packageJson[section] ?? {}))),
];

const missingDependencies = dependencyNames.filter(
  (name) => !existsSync(resolve(root, "node_modules", ...name.split("/"), "package.json")),
);

if (missingDependencies.length === 0) {
  exit(0);
}

stdout.write(`Installing missing dependencies: ${missingDependencies.join(", ")}\n`);

const npmCommand = platform === "win32" ? "npm.cmd" : "npm";
execFileSync(npmCommand, ["install", "--include=dev", "--no-audit", "--no-fund"], {
  cwd: root,
  stdio: "inherit",
});
