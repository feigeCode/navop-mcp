import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  copySource,
  createBinary,
  createSentinelOutput,
  mutateJson,
  runPrepare,
  tempDir,
} from "./prepare-helpers.js";

function assertOutputUntouched(output) {
  assert.equal(fs.readFileSync(path.join(output, "sentinel.txt"), "utf8"), "keep-me");
  assert.equal(fs.existsSync(path.join(output, "package.json")), false);
}

test("rejects a platform package whose version differs from root", () => {
  const { packageDir, serverRoot } = copySource();
  mutateJson(path.join(packageDir, "platforms", "linux-x64", "package.json"), (pkg) => {
    pkg.version = "9.9.9";
  });
  const output = path.join(tempDir(), "rejected-out");

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /version/i);
  assert.match(result.stderr, /linux-x64/);
  assert.equal(fs.existsSync(output), false);
});

test("rejects a non-exact optional dependency version", () => {
  const { packageDir, serverRoot } = copySource();
  mutateJson(path.join(packageDir, "package.json"), (pkg) => {
    pkg.optionalDependencies["@navop/mcp-server-linux-arm64"] = "^0.29.0-beta.2";
  });
  const output = path.join(tempDir(), "rejected-dep-out");

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /exact version/i);
  assert.match(result.stderr, /linux-arm64/);
  assert.equal(fs.existsSync(output), false);
});

test("rejects missing repository provenance metadata before modifying output", () => {
  for (const relative of ["package.json", "platforms/linux-x64/package.json"]) {
    const { packageDir, serverRoot } = copySource();
    mutateJson(path.join(packageDir, relative), (pkg) => {
      delete pkg.repository;
    });
    const output = createSentinelOutput();

    const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /repository/i);
    assertOutputUntouched(output);
  }
});

test("rejects old navop repository paths in provenance metadata", () => {
  for (const relative of ["package.json", "platforms/linux-x64/package.json"]) {
    const { packageDir, serverRoot } = copySource();
    mutateJson(path.join(packageDir, relative), (pkg) => {
      pkg.repository.url = "git+https://github.com/feigeCode/navop.git";
      pkg.repository.directory = "apps/navop-server/npm";
    });
    const output = createSentinelOutput();

    const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /repository/i);
    assert.match(result.stderr, /navop-mcp/);
    assertOutputUntouched(output);
  }
});

test("requires --server-root before modifying output", () => {
  const { packageDir } = copySource();
  const output = createSentinelOutput();

  const result = runPrepare(packageDir, null, ["--platform", "root", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--server-root/);
  assertOutputUntouched(output);
});

test("rejects a Cargo version mismatch before modifying output", () => {
  const { packageDir, serverRoot } = copySource();
  const cargoFile = path.join(serverRoot, "apps", "navop-server", "Cargo.toml");
  fs.writeFileSync(
    cargoFile,
    ["[package]", 'name = "navop-server"', 'version = "9.9.9"', ""].join("\n"),
  );
  const output = createSentinelOutput();

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Cargo/i);
  assert.match(result.stderr, /9\.9\.9/);
  assertOutputUntouched(output);
});

test("rejects missing license files before modifying output", () => {
  for (const licenseName of ["LICENSE-APACHE", "NAVOP_LICENSE"]) {
    const { packageDir, serverRoot } = copySource();
    fs.rmSync(path.join(packageDir, licenseName));
    const output = createSentinelOutput();

    const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(licenseName));
    assertOutputUntouched(output);
  }
});

test("rejects license metadata mismatches", () => {
  const { packageDir, serverRoot } = copySource();
  mutateJson(path.join(packageDir, "platforms", "darwin-arm64", "package.json"), (pkg) => {
    pkg.license = "MIT";
    pkg.files = ["bin/"];
  });
  const output = path.join(tempDir(), "bad-license-meta-out");

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /license/);
  assert.match(result.stderr, /LICENSE-APACHE/);
  assert.equal(fs.existsSync(output), false);
});

test("rejects a missing root README before modifying output", () => {
  const { packageDir, serverRoot } = copySource();
  fs.rmSync(path.join(packageDir, "README.md"));
  const output = createSentinelOutput();

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md/);
  assertOutputUntouched(output);
});

test("rejects a missing launcher source before modifying output", () => {
  const { packageDir, serverRoot } = copySource();
  const output = createSentinelOutput();
  fs.rmSync(path.join(packageDir, "dist", "navop-mcp-server.js"));

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /launcher/);
  assertOutputUntouched(output);
});

test("rejects an unknown platform and a missing binary", () => {
  const { packageDir, serverRoot } = copySource();
  const output = path.join(tempDir(), "out");

  let result = runPrepare(packageDir, serverRoot, ["--platform", "plan9-x64", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /platform/i);

  result = runPrepare(packageDir, serverRoot, ["--platform", "linux-x64", "--output", output]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--binary/);
});

test("refuses an output directory that contains or overlaps the source package", () => {
  const { packageDir, repositoryRoot, serverRoot } = copySource();
  let result = runPrepare(packageDir, serverRoot, [
    "--platform", "root", "--output", repositoryRoot,
  ]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /output directory/i);
  assert.ok(fs.existsSync(path.join(packageDir, "prepare.mjs")));

  const nestedOutput = path.join(packageDir, "staging-out");
  result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", nestedOutput]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /output directory/i);
  assert.equal(fs.existsSync(nestedOutput), false);
});

test("refuses an output directory that overlaps the server root", () => {
  const { packageDir, serverRoot } = copySource();
  const marker = path.join(serverRoot, "keep-server.txt");
  fs.writeFileSync(marker, "do not delete");

  const result = runPrepare(packageDir, serverRoot, ["--platform", "root", "--output", serverRoot]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /server root/i);
  assert.equal(fs.readFileSync(marker, "utf8"), "do not delete");
});

test("refuses a binary located inside the output directory before modifying output", () => {
  const { packageDir, serverRoot } = copySource();
  const output = createSentinelOutput();
  const binary = createBinary("#!/bin/sh\nexit 0\n");
  const insideBinary = path.join(output, "built-navop-server");
  fs.renameSync(binary, insideBinary);
  fs.chmodSync(insideBinary, 0o755);

  const result = runPrepare(packageDir, serverRoot, [
    "--platform", "linux-x64", "--binary", insideBinary, "--output", output,
  ]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /inside --output/);
  assertOutputUntouched(output);
});
