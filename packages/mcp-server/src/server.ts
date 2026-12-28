import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const PACKAGE_PREFIX = "@navop/mcp-server";
const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const PLATFORM_PACKAGES: Readonly<Record<string, string>> = {
  "darwin-arm64": "darwin-arm64",
  "darwin-x64": "darwin-x64",
  "linux-arm64": "linux-arm64",
  "linux-x64": "linux-x64",
  "win32-ia32": "win32-x86",
  "win32-x64": "win32-x64",
};

export interface ServerBinaryOptions {
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly platform?: string | undefined;
  readonly arch?: string | undefined;
}

export interface RunServerOptions extends ServerBinaryOptions {
  readonly argv?: readonly string[] | undefined;
  readonly binary?: string | undefined;
  readonly cwd?: string | undefined;
  readonly stdio?: "inherit" | "pipe" | "ignore" | undefined;
  readonly forwardSignals?: boolean | undefined;
}

export interface ServerExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function platformKey(platform: string, arch: string): string {
  const key = `${platform}-${arch}`;
  const mapped = PLATFORM_PACKAGES[key];
  if (!mapped) {
    const supported = Object.keys(PLATFORM_PACKAGES).join(", ");
    throw new Error(
      `unsupported platform "${key}". Supported platforms: ${supported}. ` +
        "Set NAVOP_MCP_SERVER_BINARY to a navop-server binary for other platforms.",
    );
  }
  return mapped;
}

function assertExecutable(binary: string, source: string, platform: string): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(binary);
  } catch (error) {
    if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`${source} binary does not exist: ${binary}`);
    }
    throw new Error(`cannot access ${source} binary ${binary}: ${errorMessage(error)}`);
  }
  if (!stat.isFile()) {
    throw new Error(`${source} binary is not a file: ${binary}`);
  }
  if (platform !== "win32") {
    try {
      fs.accessSync(binary, fs.constants.X_OK);
    } catch {
      throw new Error(
        `${source} binary is not executable: ${binary} (run chmod +x or reinstall the package)`,
      );
    }
  }
}

function resolveOverride(override: string, platform: string): string {
  const looksLikePath =
    override.includes("/") || override.includes("\\") || path.isAbsolute(override);
  if (looksLikePath || fs.existsSync(override)) {
    assertExecutable(override, "NAVOP_MCP_SERVER_BINARY", platform);
  }
  return override;
}

function resolvePlatformBinary(platform: string, arch: string): string {
  const key = platformKey(platform, arch);
  const packageName = `${PACKAGE_PREFIX}-${key}`;
  const nodeRequire = createRequire(import.meta.url);
  let packageJsonPath: string;
  try {
    packageJsonPath = nodeRequire.resolve(`${packageName}/package.json`);
  } catch (error) {
    if (error && (error as NodeJS.ErrnoException).code === "MODULE_NOT_FOUND") {
      throw new Error(
        `platform package "${packageName}" is not installed for ${platform}-${arch}. ` +
          "Reinstall @navop/mcp-server or set NAVOP_MCP_SERVER_BINARY to a navop-server binary.",
      );
    }
    throw new Error(`failed to resolve platform package "${packageName}": ${errorMessage(error)}`);
  }
  const binaryName = platform === "win32" ? "navop-server.exe" : "navop-server";
  const binary = path.join(path.dirname(packageJsonPath), "bin", binaryName);
  assertExecutable(binary, `platform package "${packageName}"`, platform);
  return binary;
}

export function resolveServerBinary(options: ServerBinaryOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const override = env.NAVOP_MCP_SERVER_BINARY;
  if (typeof override === "string" && override !== "") {
    return resolveOverride(override, platform);
  }
  return resolvePlatformBinary(platform, arch);
}

function formatSpawnError(binary: string, error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT") return `${binary} does not exist or was not found on PATH`;
  if (code === "EACCES") return `binary is not executable: ${binary}`;
  return `failed to start ${binary}: ${error instanceof Error ? error.message : "unknown error"}`;
}

function startSignalForwarding(child: ChildProcess, isFinished: () => boolean): () => void {
  const handlers = new Map<NodeJS.Signals, () => void>();
  for (const signal of FORWARDED_SIGNALS) {
    const handler = () => {
      if (isFinished() || child.exitCode !== null || child.signalCode !== null) return;
      try {
        child.kill(signal);
      } catch {
        // The child may have exited between the state check and kill().
      }
    };
    handlers.set(signal, handler);
    try {
      process.on(signal, handler);
    } catch {
      // Some signals are not available on every platform.
    }
  }
  return () => {
    for (const [signal, handler] of handlers) {
      process.removeListener(signal, handler);
    }
  };
}

function waitForChild(
  child: ChildProcess,
  binary: string,
  forwardSignals: boolean,
): Promise<ServerExit> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = forwardSignals ? startSignalForwarding(child, () => settled) : () => {};
    const settle = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    child.once("error", (error) => {
      settle(() => reject(new Error(formatSpawnError(binary, error))));
    });
    child.once("exit", (code, signal) => {
      settle(() => resolve({ code, signal }));
    });
  });
}

export async function runServer(options: RunServerOptions = {}): Promise<ServerExit> {
  const env = options.env ?? process.env;
  const binary =
    options.binary ??
    resolveServerBinary({ env, platform: options.platform, arch: options.arch });
  const userArgs = options.argv ?? [];
  const args = userArgs.length === 0 ? ["mcp", "--stdio"] : [...userArgs];
  const stdio = options.stdio ?? "inherit";
  const spawnOptions: SpawnOptions = { stdio, env };
  if (options.cwd !== undefined) spawnOptions.cwd = options.cwd;
  let child: ChildProcess;
  try {
    child = spawn(binary, args, spawnOptions);
  } catch (error) {
    throw new Error(formatSpawnError(binary, error));
  }
  return waitForChild(child, binary, options.forwardSignals ?? true);
}
