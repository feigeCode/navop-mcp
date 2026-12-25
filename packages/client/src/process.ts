import { spawn, type SpawnOptions } from "node:child_process";
import { createRequire } from "node:module";
import { Duplex } from "node:stream";
import { pathToFileURL } from "node:url";

import { NavopError } from "./errors.js";

export interface ProcessStreamOptions {
  args?: readonly string[];
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

export interface ProcessStream {
  stream: Duplex;
  terminate: () => void;
  close: () => void;
}

export function createProcessStream(
  command: string,
  options: ProcessStreamOptions = {},
): ProcessStream {
  const args = [...(options.args ?? ["mcp", "--stdio"])];
  const spawnOptions: SpawnOptions = {
    stdio: ["pipe", "pipe", "inherit"],
    env: options.env ?? process.env,
    windowsHide: true,
  };
  if (options.cwd !== undefined) spawnOptions.cwd = options.cwd;
  const child = spawn(command, args, spawnOptions);
  if (!child.stdin || !child.stdout) {
    child.kill();
    throw new NavopError("runtime_unavailable", `Cannot open stdio for ${command}`);
  }
  const stream = Duplex.from({ writable: child.stdin, readable: child.stdout });
  child.once("error", (error) => stream.destroy(error));
  let closed = false;
  let terminated = false;
  let forceTimer: NodeJS.Timeout | undefined;
  function close() {
    if (closed) return;
    closed = true;
    if (forceTimer) clearTimeout(forceTimer);
    if (!stream.destroyed) stream.end();
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    stream.destroy();
    child.unref();
  }
  function terminate() {
    if (terminated || closed) return;
    terminated = true;
    stream.end();
    child.unref();
    forceTimer = setTimeout(close, 1000);
    forceTimer.unref();
  }
  return { stream, terminate, close };
}

export async function resolveServerCommand(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): Promise<string> {
  const override = env.NAVOP_MCP_SERVER_BINARY?.trim();
  if (override) return override;
  let entry: string;
  try {
    entry = createRequire(import.meta.url).resolve("@navop/mcp-server");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") {
      throw resolutionError(error);
    }
    if (platform === "win32") {
      throw new NavopError(
        "runtime_unavailable",
        "Install @navop/mcp-server or set NAVOP_MCP_SERVER_BINARY to the native navop-server.exe path; Windows cannot execute the npm .cmd shim directly.",
      );
    }
    return "navop-server";
  }
  try {
    const module = await import(pathToFileURL(entry).href) as {
      resolveServerBinary: (options: { env: NodeJS.ProcessEnv; platform: string }) => string;
    };
    return module.resolveServerBinary({ env, platform });
  } catch (error) {
    throw resolutionError(error);
  }
}

function resolutionError(error: unknown): NavopError {
  const message = error instanceof Error ? error.message : String(error);
  return new NavopError(
    "runtime_unavailable",
    `Unable to resolve the navop-server binary: ${message}. Install @navop/mcp-server or set NAVOP_MCP_SERVER_BINARY explicitly.`,
    { cause: message },
  );
}
