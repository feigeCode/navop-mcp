import type { Readable, Writable } from "node:stream";

import {
  connectRuntimeSocket,
  createProcessStream,
  NavopError,
  readDiscovery,
  resolveDiscoveryPath,
  resolveServerCommand,
  type DiscoveryDocument,
} from "@navop/client";

const CONNECTION_ATTEMPTS = 5;
const CONNECTION_RETRY_DELAY_MS = 75;
const SERVER_ARGS = ["mcp", "--stdio"] as const;

export type BridgeBackend = "auto" | "desktop" | "server";

export interface BridgeOptions {
  backend?: BridgeBackend;
  discoveryPath?: string;
}

export async function runBridgeForBackend(
  options: BridgeOptions = {},
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  const backend = options.backend ?? "auto";
  if (backend === "server") {
    await runBridgeFromServer(undefined, input, output);
    return;
  }
  const discoveryPath = await resolveDiscoveryPath(options.discoveryPath);
  if (backend === "desktop") {
    await runBridgeFromDiscovery(discoveryPath, input, output);
    return;
  }
  try {
    await runBridgeFromDiscovery(discoveryPath, input, output);
  } catch (error) {
    if (!(error instanceof NavopError) || error.code !== "runtime_unavailable") throw error;
    await startFallbackServer(error, input, output);
  }
}

export async function runBridgeFromServer(
  command: string | undefined = undefined,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  const binary = command ?? await resolveServerCommand(process.env);
  const processStream = createProcessStream(binary, { args: [...SERVER_ARGS], env: process.env });
  try {
    await pipeBridge(processStream.stream, input, output, processStream.terminate);
  } catch (error) {
    if (error instanceof NavopError) throw error;
    throw serverStartupError(error);
  } finally {
    processStream.close();
  }
}

export async function runBridge(
  discovery: DiscoveryDocument,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  const socket = await connectRuntimeSocket(discovery);
  await pipeBridge(socket, input, output);
}

export async function runBridgeFromDiscovery(
  discoveryPath: string,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < CONNECTION_ATTEMPTS; attempt += 1) {
    try {
      const socket = await connectRuntimeSocket(await readDiscovery(discoveryPath));
      await pipeBridge(socket, input, output);
      return;
    } catch (error) {
      lastError = error;
      if (attempt + 1 >= CONNECTION_ATTEMPTS || !isRetryableStartupError(error)) throw error;
      await delay(CONNECTION_RETRY_DELAY_MS * 2 ** attempt);
    }
  }
  throw lastError;
}

async function startFallbackServer(
  desktopError: NavopError,
  input: Readable,
  output: Writable,
): Promise<void> {
  try {
    await runBridgeFromServer(undefined, input, output);
  } catch (error) {
    const serverMessage = error instanceof Error ? error.message : String(error);
    throw new NavopError(
      "runtime_unavailable",
      `${desktopError.message} Automatic server startup also failed: ${serverMessage}`,
      { desktopError, serverError: serverMessage },
    );
  }
}

function serverStartupError(error: unknown): NavopError {
  const message = error instanceof Error ? error.message : String(error);
  return new NavopError(
    "runtime_unavailable",
    `Cannot start navop-server over stdio: ${message}. Ensure @navop/mcp-server is installed or set NAVOP_MCP_SERVER_BINARY to its binary path.`,
    { cause: message, backend: "server" },
  );
}

async function pipeBridge(
  socket: import("node:stream").Duplex,
  input: Readable,
  output: Writable,
  onClose?: () => void,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    if (onClose) input.once("end", onClose);
    input.pipe(socket);
    socket.pipe(output);
    socket.once("end", resolve);
    socket.once("close", resolve);
    socket.once("error", reject);
    input.once("error", reject);
    output.once("error", reject);
  });
}

function isRetryableStartupError(error: unknown): boolean {
  if (!(error instanceof NavopError)) return false;
  if (error.code === "connection_closed") return true;
  if (error.code !== "runtime_unavailable") return false;
  if (!error.details || typeof error.details !== "object") return true;
  return (error.details as { retryable?: unknown }).retryable !== false;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
