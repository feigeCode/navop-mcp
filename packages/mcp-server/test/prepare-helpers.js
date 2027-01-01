import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const isWindows = process.platform === "win32";
export const VERSION = readJson(path.join(packageRoot, "package.json")).version;
export const APACHE_TEXT = "Apache License 2.0\n";
export const NAVOP_TEXT = "Navop License\n";

export function tempDir(prefix = "navop-mcp-server-prepare-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function writeServerMetadata(serverRoot, options = {}) {
  const version = options.version || VERSION;
  const serverDir = path.join(serverRoot, "apps", "navop-server");
  fs.mkdirSync(serverDir, { recursive: true });
  fs.writeFileSync(
    path.join(serverDir, "Cargo.toml"),
    ["[package]", 'name = "navop-server"', `version = "${version}"`, ""].join("\n"),
  );
}

export function copySource() {
  const repositoryRoot = tempDir("navop-mcp-server-repository-");
  const packageDir = path.join(repositoryRoot, "packages", "mcp-server");
  fs.cpSync(packageRoot, packageDir, {
    recursive: true,
    filter: (source) => !source.split(path.sep).includes("node_modules"),
  });
  fs.writeFileSync(path.join(packageDir, "LICENSE-APACHE"), APACHE_TEXT);
  fs.writeFileSync(path.join(packageDir, "NAVOP_LICENSE"), NAVOP_TEXT);
  const serverRoot = path.join(repositoryRoot, "server");
  writeServerMetadata(serverRoot);
  return { repositoryRoot, packageDir, serverRoot };
}

export function runPrepare(packageDir, serverRoot, args) {
  const fullArgs = [...args];
  if (serverRoot) {
    fullArgs.push("--server-root", serverRoot);
  }
  return spawnSync(process.execPath, [path.join(packageDir, "prepare.mjs"), ...fullArgs], {
    cwd: packageDir,
    encoding: "utf8",
  });
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function mutateJson(file, callback) {
  const value = readJson(file);
  callback(value);
  writeJson(file, value);
}

export function createBinary(contents, name = "built-navop-server") {
  const dir = tempDir();
  const binary = path.join(dir, name);
  fs.writeFileSync(binary, contents);
  fs.chmodSync(binary, 0o644);
  return binary;
}

export function createSentinelOutput() {
  const output = path.join(tempDir(), "existing-output");
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, "sentinel.txt"), "keep-me");
  return output;
}
