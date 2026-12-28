import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const launcher = path.join(packageRoot, "dist", "navop-mcp-server.js");
export const isWindows = process.platform === "win32";

export function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "navop-mcp-server-launcher-"));
}

export function cleanEnv(extra = {}) {
  const env = { ...process.env };
  delete env.NAVOP_MCP_SERVER_BINARY;
  delete env.NAVOP_DATA_DIR;
  delete env.NAVOP_MASTER_KEY_FILE;
  Object.assign(env, extra);
  return env;
}

export function writeExecutable(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  fs.chmodSync(file, 0o755);
  return file;
}

export function writeFakeBinary(dir, body, name = "fake-navop-server") {
  if (isWindows) {
    throw new Error("POSIX test helper used on Windows");
  }
  return writeExecutable(
    path.join(dir, name),
    `#!/usr/bin/env node\n'use strict';\n${body}\n`,
  );
}

export function platformKey() {
  const arch = process.arch === "ia32" ? "x86" : process.arch;
  return `${process.platform}-${arch}`;
}

export function copyLauncher(dir) {
  const distSource = path.join(packageRoot, "dist");
  const distDest = path.join(dir, "dist");
  fs.cpSync(distSource, distDest, { recursive: true });
  const packageJson = path.join(dir, "package.json");
  if (!fs.existsSync(packageJson)) {
    fs.writeFileSync(packageJson, `${JSON.stringify({ type: "module" }, null, 2)}\n`);
  }
  const copiedLauncher = path.join(distDest, "navop-mcp-server.js");
  fs.chmodSync(copiedLauncher, 0o755);
  return copiedLauncher;
}

export function waitForFile(file, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const check = () => {
      if (fs.existsSync(file)) {
        resolve();
        return;
      }
      if (Date.now() > deadline) {
        reject(new Error(`timed out waiting for ${file}`));
        return;
      }
      setTimeout(check, 20);
    };
    check();
  });
}
