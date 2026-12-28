#!/usr/bin/env node
import { runBridgeForBackend, type BridgeBackend, type BridgeOptions } from "./bridge.js";
import { exitCode, NavopError } from "@navop/client";
import { PACKAGE_VERSION } from "./version.js";

const USAGE = "Usage: navop-mcp [--backend <mode>] [--discovery <path>]";
const HELP = [
  USAGE,
  "",
  "Options:",
  "  --backend <mode>  Select auto (default), desktop, or on-demand server",
  "  --discovery <path>  Use an explicit discovery file for desktop mode",
  "  -h, --help          Show help",
  "  -V, --version       Show version",
  "",
].join("\n");

async function main(argv: string[]): Promise<void> {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(HELP);
    return;
  }
  if (argv.includes("--version") || argv.includes("-V")) {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return;
  }
  await runBridgeForBackend(parseArguments(argv));
}

export function parseArguments(argv: string[]): BridgeOptions {
  const options: BridgeOptions = { backend: "auto" };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    // The 0.1.x launcher was `navop mcp --discovery <path>`; Navop builds released
    // before the arg removal still generate that positional, so accept and ignore it.
    if (index === 0 && token === "mcp") continue;
    if (token === "--backend") {
      options.backend = parseBackend(requiredValue(argv, ++index, token));
    } else if (token === "--discovery") {
      options.discoveryPath = requiredValue(argv, ++index, token);
    } else {
      throw new NavopError("invalid_arguments", USAGE);
    }
  }
  if (options.backend === "server" && options.discoveryPath !== undefined) {
    throw new NavopError("invalid_arguments", "--discovery cannot be used with --backend server");
  }
  return options;
}

function parseBackend(value: string): BridgeBackend {
  if (value === "auto" || value === "desktop" || value === "server") return value;
  throw new NavopError("invalid_arguments", "--backend must be auto, desktop, or server");
}

function requiredValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (!value) throw new NavopError("invalid_arguments", `${flag} requires a value`);
  return value;
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = exitCode(error);
});
