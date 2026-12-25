import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  mutateJson,
  packageRoot,
  readJson,
  tempDir,
  writeJson,
} from "./prepare-helpers.js";

const PLATFORMS = [
  "darwin-arm64",
  "darwin-x64",
  "linux-arm64",
  "linux-x64",
  "win32-x64",
  "win32-x86",
];
const NEXT_VERSION = "0.30.0";

function copyPackage() {
  const repositoryRoot = tempDir("navop-mcp-server-sync-");
  const packageDir = path.join(repositoryRoot, "packages", "mcp-server");
  fs.cpSync(packageRoot, packageDir, {
    recursive: true,
    filter: (source) => !source.split(path.sep).includes("node_modules"),
  });
  const mcpDir = path.join(repositoryRoot, "packages", "mcp");
  fs.mkdirSync(mcpDir, { recursive: true });
  writeJson(path.join(mcpDir, "package.json"), { name: "@navop/mcp", version: "0.3.2" });
  return { repositoryRoot, packageDir };
}

function runSync(packageDir, args) {
  return spawnSync(process.execPath, [path.join(packageDir, "sync-version.mjs"), ...args], {
    cwd: packageDir,
    encoding: "utf8",
  });
}

function packageFiles(packageDir) {
  return [
    path.join(packageDir, "package.json"),
    ...PLATFORMS.map((platform) => path.join(packageDir, "platforms", platform, "package.json")),
  ];
}

function snapshot(packageDir) {
  return Object.fromEntries(
    packageFiles(packageDir).map((file) => [file, fs.readFileSync(file, "utf8")]),
  );
}

test("syncs root, platform packages and optionalDependencies without touching @navop/mcp", () => {
  const { repositoryRoot, packageDir } = copyPackage();
  const mcpFile = path.join(repositoryRoot, "packages", "mcp", "package.json");
  const mcpBefore = fs.readFileSync(mcpFile, "utf8");

  const result = runSync(packageDir, [NEXT_VERSION]);
  assert.equal(result.status, 0, result.stderr);
  const rootPackage = readJson(path.join(packageDir, "package.json"));
  assert.equal(rootPackage.version, NEXT_VERSION);
  for (const platform of PLATFORMS) {
    const packageName = `@navop/mcp-server-${platform}`;
    assert.equal(rootPackage.optionalDependencies[packageName], NEXT_VERSION);
    const platformPackage = readJson(
      path.join(packageDir, "platforms", platform, "package.json"),
    );
    assert.equal(platformPackage.version, NEXT_VERSION);
  }
  assert.equal(fs.readFileSync(mcpFile, "utf8"), mcpBefore);
});

test("--version form is accepted", () => {
  const { packageDir } = copyPackage();
  const result = runSync(packageDir, ["--version", "0.31.0-beta.1"]);
  assert.equal(result.status, 0, result.stderr);
  const rootPackage = readJson(path.join(packageDir, "package.json"));
  assert.equal(rootPackage.version, "0.31.0-beta.1");
  assert.equal(rootPackage.optionalDependencies["@navop/mcp-server-win32-x86"], "0.31.0-beta.1");
});

test("invalid package state fails without writing any file", () => {
  const cases = [
    {
      label: "non-module root package",
      mutate: (packageDir) => mutateJson(path.join(packageDir, "package.json"), (pkg) => {
        pkg.type = "commonjs";
      }),
      pattern: /type/i,
    },
    {
      label: "wrong platform package name",
      mutate: (packageDir) => mutateJson(
        path.join(packageDir, "platforms", "linux-arm64", "package.json"),
        (pkg) => { pkg.name = "@navop/mcp-server-linux-riscv64"; },
      ),
      pattern: /linux-arm64/i,
    },
    {
      label: "unexpected optional dependency",
      mutate: (packageDir) => mutateJson(path.join(packageDir, "package.json"), (pkg) => {
        pkg.optionalDependencies["@navop/mcp-server-plan9-x64"] = "0.29.0-beta.2";
      }),
      pattern: /unexpected/i,
    },
    {
      label: "missing optional dependency",
      mutate: (packageDir) => mutateJson(path.join(packageDir, "package.json"), (pkg) => {
        delete pkg.optionalDependencies["@navop/mcp-server-darwin-x64"];
      }),
      pattern: /missing/i,
    },
  ];

  for (const entry of cases) {
    const { packageDir } = copyPackage();
    entry.mutate(packageDir);
    const before = snapshot(packageDir);
    const result = runSync(packageDir, [NEXT_VERSION]);
    assert.notEqual(result.status, 0, entry.label);
    assert.match(result.stderr, entry.pattern, entry.label);
    assert.deepEqual(snapshot(packageDir), before, entry.label);
  }
});

test("write failures restore every manifest", { skip: process.platform === "win32" }, () => {
  const { packageDir } = copyPackage();
  const before = snapshot(packageDir);
  const target = path.join(packageDir, "platforms", "win32-x86", "package.json");
  fs.chmodSync(target, 0o444);

  try {
    const result = runSync(packageDir, [NEXT_VERSION]);
    assert.notEqual(result.status, 0);
    assert.deepEqual(snapshot(packageDir), before);
  } finally {
    fs.chmodSync(target, 0o644);
  }
});

test("invalid version strings fail without writing any file", () => {
  for (const version of ["latest", "^0.30.0", "~0.30.0", "v0.30.0", "0.30"]) {
    const { packageDir } = copyPackage();
    const before = snapshot(packageDir);
    const result = runSync(packageDir, [version]);
    assert.notEqual(result.status, 0, version);
    assert.match(result.stderr, /version/i, version);
    assert.deepEqual(snapshot(packageDir), before, version);
  }
});
