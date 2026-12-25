import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { resolveServerCommand } from "../packages/client/dist/index.js";

const cli = path.resolve("packages/cli/dist/navop.js");

function fakeServer(root) {
  const executable = path.join(root, "fake-navop-server");
  const source = `#!/usr/bin/env node
let pending = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  pending += chunk;
  const lines = pending.split("\\n");
  pending = lines.pop();
  for (const line of lines) {
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    if (message.id === undefined) continue;
    let result;
    if (message.method === "initialize") {
      result = { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "fake", version: "1" }, instructions: "permission_mode=deny" };
    } else if (message.method === "tools/list") {
      result = { tools: [{ name: "connections_list", inputSchema: { type: "object" } }] };
    } else if (message.method === "tools/call") {
      result = { structuredContent: { connections: [] } };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\\n");
  }
});
process.stdin.on("end", () => process.exit(0));
`;
  fs.writeFileSync(executable, source);
  fs.chmodSync(executable, 0o755);
  return executable;
}

test("server backend starts a stdio server on demand for status", { skip: process.platform === "win32" }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "navop-server-backend-"));
  const result = spawnSync(process.execPath, [cli, "status", "--backend", "server", "--json"], {
    encoding: "utf8",
    env: { ...process.env, NAVOP_MCP_SERVER_BINARY: fakeServer(root) },
  });

  assert.equal(result.status, 0, result.stderr);
  const response = JSON.parse(result.stdout);
  assert.equal(response.ok, true);
  assert.equal(response.result.running, true);
  assert.equal(response.result.backend, "server");
  assert.equal(response.result.discovery, null);
  assert.deepEqual(response.result.availableTools, ["connections_list"]);
  assert.equal(result.stderr, "");
});

test("server backend waits for list, schema, and tool responses before closing stdio", { skip: process.platform === "win32" }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "navop-server-responses-"));
  const env = { ...process.env, NAVOP_MCP_SERVER_BINARY: fakeServer(root) };

  const tools = spawnSync(process.execPath, [cli, "tools", "--backend", "server", "--json"], {
    encoding: "utf8",
    env,
  });
  assert.equal(tools.status, 0, tools.stdout || tools.stderr);
  assert.equal(JSON.parse(tools.stdout).result[0].name, "connections_list");

  const schema = spawnSync(
    process.execPath,
    [cli, "tool", "schema", "connections.list", "--backend", "server", "--json"],
    { encoding: "utf8", env },
  );
  assert.equal(schema.status, 0, schema.stdout || schema.stderr);
  assert.equal(JSON.parse(schema.stdout).result.name, "connections_list");

  const called = spawnSync(
    process.execPath,
    [cli, "connections", "list", "--backend", "server", "--json"],
    { encoding: "utf8", env },
  );
  assert.equal(called.status, 0, called.stdout || called.stderr);
  assert.deepEqual(JSON.parse(called.stdout), { ok: true, result: { connections: [] } });
});

test("auto backend starts the server when desktop discovery is unavailable", { skip: process.platform === "win32" }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "navop-auto-server-"));
  const result = spawnSync(process.execPath, [cli, "status", "--json"], {
    encoding: "utf8",
    env: {
      ...process.env,
      NAVOP_MCP_DISCOVERY: path.join(root, "missing-discovery.json"),
      NAVOP_MCP_SERVER_BINARY: fakeServer(root),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const response = JSON.parse(result.stdout);
  assert.equal(response.result.backend, "server");
  assert.equal(response.result.discovery, null);
});

test("auto backend uses a live desktop endpoint before starting the server", async () => {
  const token = "a".repeat(64);
  const server = net.createServer((socket) => {
    let pending = "";
    socket.on("end", () => socket.end());
    socket.on("data", (chunk) => {
      pending += chunk.toString();
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) {
        if (!line || line === token) continue;
        const message = JSON.parse(line);
        if (message.id === undefined) continue;
        const result = message.method === "initialize"
          ? { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "desktop", version: "1" } }
          : { tools: [] };
        socket.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\n");
        if (message.method === "tools/list") socket.end();
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "navop-auto-desktop-"));
  const discovery = path.join(root, "public-mcp.json");
  fs.writeFileSync(discovery, JSON.stringify({
    version: 1,
    app: "navop",
    pid: process.pid,
    host: "127.0.0.1",
    port: server.address().port,
    token,
    mode: "persistent",
  }));
  try {
    const child = spawn(process.execPath, [cli, "status", "--json"], {
      env: { ...process.env, NAVOP_MCP_DISCOVERY: discovery },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const status = await new Promise((resolve) => child.once("close", resolve));
    assert.equal(status, 0, stderr);
    assert.equal(JSON.parse(stdout).result.backend, "desktop");
  } finally {
    server.close();
  }
});

test("server timeout terminates an unresponsive child and lets the CLI exit", { skip: process.platform === "win32" }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "navop-server-timeout-"));
  const executable = path.join(root, "unresponsive-server");
  const exitFile = path.join(root, "terminated");
  fs.writeFileSync(executable, `#!/usr/bin/env node
const fs = require("fs");
process.on("exit", () => {
  fs.writeFileSync(process.env.FAKE_EXIT_FILE, "terminated");
});
process.on("SIGTERM", () => process.exit(0));
process.stdin.resume();
setInterval(() => {}, 1000);
`);
  fs.chmodSync(executable, 0o755);

  const result = spawnSync(process.execPath, [cli, "status", "--backend", "server", "--json", "--timeout", "1000"], {
    encoding: "utf8",
    timeout: 6000,
    env: { ...process.env, NAVOP_MCP_SERVER_BINARY: executable, FAKE_EXIT_FILE: exitFile },
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 8, result.stdout || result.stderr);
  assert.match(result.stdout, /timed out|Cannot start/);
  for (let attempt = 0; attempt < 100 && !fs.existsSync(exitFile); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(fs.readFileSync(exitFile, "utf8"), "terminated");
});

test("server spawn failure returns promptly with a useful error", () => {
  const result = spawnSync(process.execPath, [cli, "status", "--backend", "server", "--json"], {
    encoding: "utf8",
    timeout: 4000,
    env: { ...process.env, NAVOP_MCP_SERVER_BINARY: path.join(os.tmpdir(), "missing-navop-server") },
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 3);
  assert.match(result.stdout, /Cannot start navop-server|not found|does not exist/);
});

test("binary resolution failures remain runtime_unavailable errors", async () => {
  await assert.rejects(
    () => resolveServerCommand({}, "unsupported-os"),
    (error) => error.code === "runtime_unavailable" && /navop-server/.test(error.message),
  );
});

test("server backend rejects invalid modes and desktop discovery", () => {
  const invalid = spawnSync(process.execPath, [cli, "status", "--backend", "invalid", "--json"], {
    encoding: "utf8",
  });
  assert.equal(invalid.status, 2);
  assert.match(invalid.stdout, /--backend/);

  const discovery = spawnSync(
    process.execPath,
    [cli, "status", "--backend", "server", "--discovery", "/tmp/unused.json", "--json"],
    { encoding: "utf8" },
  );
  assert.equal(discovery.status, 2);
  assert.match(discovery.stdout, /--discovery/);
});
