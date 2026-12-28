import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";

import { runBridge, runBridgeFromDiscovery } from "../packages/mcp/dist/index.js";

const launcher = path.resolve("packages/mcp/dist/navop-mcp.js");

test("stdio bridge sends token first and copies bytes in both directions", async () => {
  let received = "";
  const server = net.createServer((socket) => {
    socket.on("data", (chunk) => {
      received += chunk.toString();
      if (received.endsWith("payload")) {
        socket.end("response");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const input = new PassThrough();
  const output = new PassThrough();
  let response = "";
  output.setEncoding("utf8");
  output.on("data", (chunk) => { response += chunk; });
  const bridge = runBridge({
    version: 1,
    app: "navop",
    pid: 1,
    host: "127.0.0.1",
    port: address.port,
    token: "d".repeat(64),
    mode: "persistent",
  }, input, output);
  input.end("payload");
  await bridge;
  assert.equal(received, `${"d".repeat(64)}\npayload`);
  assert.equal(response, "response");
  server.close();
});

test("stdio bridge re-reads discovery during initial runtime startup", async () => {
  const token = "a".repeat(64);
  const root = await mkdtemp(path.join(os.tmpdir(), "navop-restart-bridge-"));
  const discovery = path.join(root, "public-mcp.json");
  const staleServer = net.createServer();
  await new Promise((resolve) => staleServer.listen(0, "127.0.0.1", resolve));
  const stalePort = staleServer.address().port;
  await new Promise((resolve) => staleServer.close(resolve));
  await writeDiscovery(discovery, stalePort, token);

  const input = new PassThrough();
  const output = new PassThrough();
  let response = "";
  output.setEncoding("utf8");
  output.on("data", (chunk) => { response += chunk; });
  input.end("payload");
  const bridge = runBridgeFromDiscovery(discovery, input, output);
  await new Promise((resolve) => setTimeout(resolve, 100));

  let received = "";
  const replacement = net.createServer((socket) => {
    socket.on("data", (chunk) => {
      received += chunk.toString();
      if (received.endsWith("payload")) socket.end("response");
    });
  });
  await new Promise((resolve) => replacement.listen(0, "127.0.0.1", resolve));
  await writeDiscovery(discovery, replacement.address().port, token);

  await bridge;
  assert.equal(received, `${token}\npayload`);
  assert.equal(response, "response");
  replacement.close();
});

test("auto backend starts a stdio server when desktop discovery is unavailable", { skip: process.platform === "win32" }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "navop-mcp-auto-server-"));
  const server = await createFakeServer(root);
  const result = await runLauncher([], {
    input: "hello",
    env: {
      ...process.env,
      NAVOP_MCP_DISCOVERY: path.join(root, "missing-discovery.json"),
      NAVOP_MCP_SERVER_BINARY: server,
    },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "server(mcp --stdio):hello");
});

test("auto backend uses a live desktop endpoint without starting the server", { skip: process.platform === "win32" }, async () => {
  const token = "b".repeat(64);
  let received = "";
  const desktop = net.createServer((socket) => {
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => { received += chunk; });
    socket.on("end", () => { socket.end("desktop-reply"); });
  });
  await new Promise((resolve) => desktop.listen(0, "127.0.0.1", resolve));
  const root = await mkdtemp(path.join(os.tmpdir(), "navop-mcp-auto-desktop-"));
  const discovery = path.join(root, "public-mcp.json");
  await writeDiscovery(discovery, desktop.address().port, token);
  const server = await createFakeServer(root);
  const marker = path.join(root, "server-started");
  try {
    const result = await runLauncher([], {
      input: "hello\n",
      env: {
        ...process.env,
        NAVOP_MCP_DISCOVERY: discovery,
        NAVOP_MCP_SERVER_BINARY: server,
        FAKE_MARKER: marker,
      },
    });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, "desktop-reply");
    assert.equal(received, `${token}\nhello\n`);
    assert.equal(existsSync(marker), false);
  } finally {
    desktop.close();
  }
});

test("explicit desktop backend never falls back to the server", { skip: process.platform === "win32" }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "navop-mcp-desktop-only-"));
  const server = await createFakeServer(root);
  const marker = path.join(root, "server-started");
  const result = await runLauncher(["--backend", "desktop"], {
    input: "hello",
    env: {
      ...process.env,
      NAVOP_MCP_DISCOVERY: path.join(root, "missing-discovery.json"),
      NAVOP_MCP_SERVER_BINARY: server,
      FAKE_MARKER: marker,
    },
  });
  assert.notEqual(result.code, 0);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Cannot read|discovery|ENOENT/i);
  assert.equal(existsSync(marker), false);
});

test("server backend skips desktop discovery and bridges stdio", { skip: process.platform === "win32" }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "navop-mcp-server-mode-"));
  const server = await createFakeServer(root);
  const result = await runLauncher(["--backend", "server"], {
    input: "hello",
    env: {
      ...process.env,
      NAVOP_MCP_DISCOVERY: path.join(root, "unused-discovery.json"),
      NAVOP_MCP_SERVER_BINARY: server,
    },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, "server(mcp --stdio):hello");
});

test("server backend rejects explicit discovery and invalid backend modes", () => {
  const mutual = spawnSyncLauncher(["--backend", "server", "--discovery", "/tmp/unused.json"]);
  assert.equal(mutual.status, 2);
  assert.equal(mutual.stdout, "");
  assert.match(mutual.stderr, /--discovery/);

  const invalid = spawnSyncLauncher(["--backend", "invalid"]);
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /--backend must be auto, desktop, or server/);

  const missing = spawnSyncLauncher(["--backend"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--backend requires a value/);
});

test("help documents the auto backend default", () => {
  const result = spawnSyncLauncher(["--help"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--backend <mode>/);
  assert.match(result.stdout, /auto \(default\), desktop, or on-demand server/);
  assert.match(result.stdout, /\[--backend <mode>\]/);
});

async function createFakeServer(root) {
  const executable = path.join(root, "fake-navop-server");
  await writeFile(executable, `#!/usr/bin/env node
const fs = require("fs");
if (process.env.FAKE_MARKER) fs.writeFileSync(process.env.FAKE_MARKER, process.argv.slice(2).join(" "));
let data = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { data += chunk; });
process.stdin.on("end", () => {
  process.stdout.write("server(" + process.argv.slice(2).join(" ") + "):" + data);
});
`);
  await chmod(executable, 0o755);
  return executable;
}

async function runLauncher(args, { input = "", env = process.env, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [launcher, ...args], { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Launcher timed out"));
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

function spawnSyncLauncher(args) {
  return spawnSync(process.execPath, [launcher, ...args], { encoding: "utf8" });
}

function writeDiscovery(file, port, token) {
  return writeFile(file, JSON.stringify({
    version: 1,
    app: "navop",
    pid: 1,
    host: "127.0.0.1",
    port,
    token,
    mode: "persistent",
  }));
}
