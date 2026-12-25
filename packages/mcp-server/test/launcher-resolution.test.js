import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

import {
  cleanEnv,
  copyLauncher,
  isWindows,
  launcher,
  packageRoot,
  platformKey,
  tempDir,
  writeExecutable,
} from "./launcher-helpers.js";

test("package declares the ESM launcher entry and built launcher is a Node script", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
  assert.equal(pkg.type, "module");
  assert.deepEqual(pkg.bin, { "navop-server": "dist/navop-mcp-server.js" });
  assert.equal(pkg.exports, "./dist/index.js");
  assert.equal(pkg.types, "./dist/index.d.ts");
  assert.match(fs.readFileSync(launcher, "utf8"), /^#!\/usr\/bin\/env node\n/);
});

test("reports a missing platform package clearly", () => {
  const dir = tempDir();
  const copiedLauncher = copyLauncher(dir);
  const result = spawnSync(process.execPath, [copiedLauncher], {
    env: cleanEnv(),
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^navop-server: /);
  assert.match(result.stderr, new RegExp(`@navop/mcp-server-${platformKey()}`));
  assert.match(result.stderr, /NAVOP_MCP_SERVER_BINARY/);
});

test("reports a non-executable binary clearly", { skip: isWindows }, () => {
  const dir = tempDir();
  const binary = path.join(dir, "not-executable");
  fs.writeFileSync(binary, "#!/bin/sh\nexit 0\n");
  fs.chmodSync(binary, 0o644);
  const result = spawnSync(process.execPath, [launcher], {
    env: cleanEnv({ NAVOP_MCP_SERVER_BINARY: binary }),
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^navop-server: /);
  assert.match(result.stderr, /not executable/i);
  assert.ok(result.stderr.includes(binary));
});

test("reports a missing override binary clearly", () => {
  const dir = tempDir();
  const binary = path.join(dir, "missing-binary");
  const result = spawnSync(process.execPath, [launcher], {
    env: cleanEnv({ NAVOP_MCP_SERVER_BINARY: binary }),
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^navop-server: /);
  assert.match(result.stderr, /does not exist/i);
  assert.ok(result.stderr.includes(binary));
});

test("resolves the platform binary from optionalDependencies layout", { skip: isWindows }, () => {
  const dir = tempDir();
  const copiedLauncher = copyLauncher(dir);
  const packageDir = path.join(dir, "node_modules", "@navop", `mcp-server-${platformKey()}`);
  fs.mkdirSync(path.join(packageDir, "bin"), { recursive: true });
  fs.writeFileSync(
    path.join(packageDir, "package.json"),
    JSON.stringify({ name: `@navop/mcp-server-${platformKey()}`, version: "0.29.0-beta.2" }),
  );
  const argsFile = path.join(dir, "args.json");
  writeExecutable(
    path.join(packageDir, "bin", "navop-server"),
    [
      "#!/usr/bin/env node",
      "'use strict';",
      `require('node:fs').writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));`,
      "",
    ].join("\n"),
  );

  const result = spawnSync(process.execPath, [copiedLauncher], {
    env: cleanEnv(),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.deepEqual(JSON.parse(fs.readFileSync(argsFile, "utf8")), ["mcp", "--stdio"]);
});

test("exports resolveServerBinary and runServer and maps win32 ia32 to win32-x86", async () => {
  const dir = tempDir();
  copyLauncher(dir);
  const packageDir = path.join(dir, "node_modules", "@navop", "mcp-server-win32-x86");
  fs.mkdirSync(path.join(packageDir, "bin"), { recursive: true });
  fs.writeFileSync(
    path.join(packageDir, "package.json"),
    JSON.stringify({ name: "@navop/mcp-server-win32-x86", version: "0.29.0-beta.2" }),
  );
  const binary = path.join(packageDir, "bin", "navop-server.exe");
  fs.writeFileSync(binary, "MZ");
  fs.chmodSync(binary, 0o755);

  const moduleUrl = pathToFileURL(path.join(dir, "dist", "index.js")).href;
  const exported = await import(moduleUrl);
  assert.equal(typeof exported.resolveServerBinary, "function");
  assert.equal(typeof exported.runServer, "function");
  const resolved = exported.resolveServerBinary({ env: {}, platform: "win32", arch: "ia32" });
  assert.equal(fs.realpathSync(resolved), fs.realpathSync(binary));
});
