import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  APACHE_TEXT,
  NAVOP_TEXT,
  VERSION,
  copySource,
  createBinary,
  isWindows,
  readJson,
  runPrepare,
  tempDir,
  writeServerMetadata,
} from "./prepare-helpers.js";

function assertStagedLicenses(output) {
  assert.equal(fs.readFileSync(path.join(output, "LICENSE-APACHE"), "utf8"), APACHE_TEXT);
  assert.equal(fs.readFileSync(path.join(output, "NAVOP_LICENSE"), "utf8"), NAVOP_TEXT);
}

test("root staging needs no binary and is clean", () => {
  const { packageDir, serverRoot } = copySource();
  const output = path.join(tempDir(), "root-out");
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, "stale.txt"), "stale");

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(output, "stale.txt")), false);
  const rootPackage = readJson(path.join(output, "package.json"));
  assert.equal(rootPackage.name, "@navop/mcp-server");
  assert.equal(rootPackage.version, VERSION);
  assert.equal(rootPackage.license, "Apache-2.0 AND LicenseRef-Navop");
  assert.deepEqual(rootPackage.bin, { "navop-server": "dist/navop-mcp-server.js" });
  assert.equal(rootPackage.exports, "./dist/index.js");
  assert.equal(rootPackage.types, "./dist/index.d.ts");
  assert.equal(rootPackage.repository.url, "git+https://github.com/feigeCode/navop-mcp.git");
  assert.equal(rootPackage.repository.directory, "packages/mcp-server");
  const stagedLauncher = path.join(output, "dist", "navop-mcp-server.js");
  assert.ok(fs.existsSync(stagedLauncher));
  assert.ok(fs.existsSync(path.join(output, "dist", "index.js")));
  assert.ok(fs.existsSync(path.join(output, "dist", "index.d.ts")));
  assert.equal(fs.readFileSync(path.join(output, "README.md"), "utf8").includes("navop-serve"), true);
  assertStagedLicenses(output);
  if (!isWindows) {
    assert.notEqual(fs.statSync(stagedLauncher).mode & 0o111, 0);
  }
  assert.equal(fs.existsSync(path.join(output, "platforms")), false);
  assert.equal(fs.existsSync(path.join(output, "prepare.mjs")), false);
});

test("copies a platform binary and licenses into the platform staging directory", () => {
  const { packageDir, serverRoot } = copySource();
  const contents = "#!/bin/sh\necho navop-server\n";
  const binary = createBinary(contents);
  const output = path.join(tempDir(), "linux-x64-out");

  const result = runPrepare(packageDir, serverRoot, [
    "--platform", "linux-x64", "--binary", binary, "--output", output,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const platformPackage = readJson(path.join(output, "package.json"));
  assert.equal(platformPackage.name, "@navop/mcp-server-linux-x64");
  assert.equal(platformPackage.version, VERSION);
  assert.equal(platformPackage.license, "Apache-2.0 AND LicenseRef-Navop");
  assert.equal(platformPackage.repository.url, "git+https://github.com/feigeCode/navop-mcp.git");
  assert.equal(platformPackage.repository.directory, "packages/mcp-server/platforms/linux-x64");
  assert.equal(platformPackage.publishConfig.access, "public");
  assert.deepEqual(platformPackage.os, ["linux"]);
  assert.deepEqual(platformPackage.cpu, ["x64"]);
  const installed = path.join(output, "bin", "navop-server");
  assert.equal(fs.readFileSync(installed, "utf8"), contents);
  if (!isWindows) {
    assert.notEqual(fs.statSync(installed).mode & 0o111, 0);
  }
  assertStagedLicenses(output);
});

test("uses navop-server.exe for Windows platform packages", () => {
  const { packageDir, serverRoot } = copySource();
  const contents = "MZ fake windows executable";
  const binary = createBinary(contents, "navop-server-build.bin");
  const output = path.join(tempDir(), "win32-x64-out");

  const result = runPrepare(packageDir, serverRoot, [
    "--platform", "win32-x64", "--binary", binary, "--output", output,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const platformPackage = readJson(path.join(output, "package.json"));
  assert.equal(platformPackage.name, "@navop/mcp-server-win32-x64");
  assert.deepEqual(platformPackage.os, ["win32"]);
  assert.deepEqual(platformPackage.cpu, ["x64"]);
  assert.equal(fs.readFileSync(path.join(output, "bin", "navop-server.exe"), "utf8"), contents);
  assert.equal(fs.existsSync(path.join(output, "bin", "navop-server")), false);
  assertStagedLicenses(output);
});

test("win32-x86 package maps to npm ia32 cpu", () => {
  const { packageDir, serverRoot } = copySource();
  const binary = createBinary("MZ", "build.exe");
  const output = path.join(tempDir(), "win32-x86-out");

  const result = runPrepare(packageDir, serverRoot, [
    "--platform", "win32-x86", "--binary", binary, "--output", output,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const platformPackage = readJson(path.join(output, "package.json"));
  assert.equal(platformPackage.name, "@navop/mcp-server-win32-x86");
  assert.deepEqual(platformPackage.os, ["win32"]);
  assert.deepEqual(platformPackage.cpu, ["ia32"]);
});

test("accepts an explicit server root override", () => {
  const { packageDir, serverRoot } = copySource();
  fs.rmSync(path.join(serverRoot, "apps", "navop-server", "Cargo.toml"));
  const altServerRoot = tempDir();
  writeServerMetadata(altServerRoot);
  const output = path.join(tempDir(), "root-override-out");

  const result = runPrepare(packageDir, altServerRoot, [
    "--platform", "root", "--output", output,
  ]);
  assert.equal(result.status, 0, result.stderr);
  assertStagedLicenses(output);
});
