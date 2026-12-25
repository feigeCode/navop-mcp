import net from "node:net";
import { Duplex } from "node:stream";

import type { DiscoveryDocument } from "./discovery.js";
import { NavopError } from "./errors.js";
import { createProcessStream, type ProcessStreamOptions } from "./process.js";
import { PACKAGE_VERSION } from "./version.js";

/// How long a single MCP request may take before the client gives up. Kept
/// generous because tools that trigger an approval dialog in Navop (permission
/// mode "ask") can legitimately take a while for the operator to confirm.
const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
/// Socket connect + handshake deadline. Deliberately separate from the request
/// timeout so a slow approval never delays the fast failure on a dead runtime.
const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export interface ProcessConnectionOptions extends ProcessStreamOptions {
  initialize?: boolean;
  timeoutMs?: number;
}

export class McpConnection {
  private buffer = "";
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<number, PendingRequest>();

  private constructor(
    private readonly socket: Duplex,
    private readonly timeoutMs: number,
    private closeHandler?: () => void,
  ) {
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => this.receive(chunk));
    socket.on("error", (error) => this.failAll(new NavopError("connection_closed", error.message)));
    socket.on("close", () => this.failAll(new NavopError("connection_closed", "Navop MCP connection closed")));
  }

  static async connect(
    discovery: Pick<DiscoveryDocument, "host" | "port" | "token">,
    options: { timeoutMs?: number; initialize?: boolean } = {},
  ): Promise<McpConnection> {
    const socket = await connectRuntimeSocket(discovery, options.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS);
    const connection = new McpConnection(socket, options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);
    if (options.initialize !== false) {
      try {
        await connection.initialize();
      } catch (error) {
        connection.close();
        throw error;
      }
    }
    return connection;
  }

  static async connectProcess(
    command: string,
    options: ProcessConnectionOptions = {},
  ): Promise<McpConnection> {
    const process = createProcessStream(command, options);
    const connection = new McpConnection(
      process.stream,
      options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      process.close,
    );
    try {
      if (options.initialize !== false) await connection.initialize();
      return connection;
    } catch (error) {
      connection.close();
      throw error;
    }
  }

  async initialize(): Promise<unknown> {
    const result = await this.request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "@navop/client", version: PACKAGE_VERSION },
    });
    this.notify("notifications/initialized");
    return result;
  }

  request(method: string, params?: unknown): Promise<any> {
    if (this.closed) return Promise.reject(new NavopError("connection_closed", "Navop MCP connection closed"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new NavopError("timeout", `MCP request timed out: ${method}`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  notify(method: string, params?: unknown): void {
    this.write({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });
  }

  close(): void {
    this.socket.end();
    const handler = this.closeHandler;
    this.closeHandler = undefined;
    handler?.();
  }

  private write(message: unknown): void {
    this.socket.write(`${JSON.stringify(message)}\n`);
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) this.receiveLine(line);
  }

  private receiveLine(line: string): void {
    let message: any;
    try {
      message = JSON.parse(line);
    } catch {
      this.failAll(new NavopError("protocol_error", "Navop MCP returned invalid JSON"));
      return;
    }
    if (typeof message.id !== "number") return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(message.id);
    if (message.error) pending.reject(new NavopError("protocol_error", message.error.message ?? "MCP error", message.error));
    else pending.resolve(message.result);
  }

  private failAll(error: NavopError): void {
    if (this.closed) return;
    this.closed = true;
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    this.pending.clear();
  }
}

export async function connectRuntimeSocket(
  discovery: Pick<DiscoveryDocument, "host" | "port" | "token">,
  timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS,
): Promise<net.Socket> {
  const socket = await connectSocket(discovery.host, discovery.port, timeoutMs);
  await writeHandshake(socket, discovery.token);
  return socket;
}

function connectSocket(host: string, port: number, timeoutMs: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new NavopError("timeout", `Timed out connecting to Navop MCP at ${host}:${port}`));
    }, timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(createRuntimeConnectError(error, host, port));
    });
  });
}

export function createRuntimeConnectError(error: NodeJS.ErrnoException, host: string, port: number): NavopError {
  const denied = error.code === "EPERM" || error.code === "EACCES";
  const endpoint = `${host}:${port}`;
  const socketError = error as NodeJS.ErrnoException & { address?: string; port?: number };
  return new NavopError(
    "runtime_unavailable",
    denied
      ? `Cannot connect to Navop MCP at ${endpoint}: local loopback access was denied by the caller's sandbox or security policy`
      : `Cannot connect to Navop MCP at ${endpoint}`,
    {
      cause: error.message,
      osCode: error.code,
      errno: error.errno,
      syscall: error.syscall,
      address: socketError.address ?? host,
      port: socketError.port ?? port,
      retryable: !denied,
      action: denied
        ? "Allow this process to access local loopback network connections, or run the command with an approved/unsandboxed execution policy."
        : "Verify that Navop is running and MCP Server is enabled, then retry.",
    },
  );
}

function writeHandshake(socket: net.Socket, token: string): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.write(`${token}\n`, (error) => {
      if (error) reject(new NavopError("connection_closed", "Failed to write Navop MCP handshake", error.message));
      else resolve();
    });
  });
}
