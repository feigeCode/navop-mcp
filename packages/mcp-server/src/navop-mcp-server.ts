#!/usr/bin/env node
import { resolveServerBinary, runServer, type ServerExit } from "./server.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fail(message: string): void {
  process.stderr.write(`navop-server: ${message}\n`);
  process.exitCode = 1;
}

function propagateExit(result: ServerExit): void {
  if (result.signal) {
    try {
      process.kill(process.pid, result.signal);
    } catch {
      process.exitCode = 1;
    }
    return;
  }
  process.exitCode = result.code === null ? 1 : result.code;
}

async function main(argv: string[]): Promise<void> {
  let binary: string;
  try {
    binary = resolveServerBinary({ env: process.env });
  } catch (error) {
    fail(errorMessage(error));
    return;
  }
  try {
    const result = await runServer({ binary, argv, env: process.env });
    propagateExit(result);
  } catch (error) {
    fail(errorMessage(error));
  }
}

main(process.argv.slice(2)).catch((error) => fail(errorMessage(error)));
