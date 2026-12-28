import { commandChildren, DOMAIN_COMMANDS } from "./catalog.js";

const DOMAINS: Array<[string, string]> = [
  ["status", "Show Navop runtime and MCP status"],
  ["ssh", "Execute and manage SSH commands"],
  ["terminal", "Operate visible Navop terminals"],
  ["db", "Query and modify databases"],
  ["redis", "Inspect and modify Redis"],
  ["mongo", "Inspect and modify MongoDB"],
  ["sftp", "Operate remote files over SFTP"],
  ["connections", "Discover and manage saved connections"],
  ["workspace", "Inspect Navop workspaces"],
  ["functions", "List and call Navop internal functions"],
  ["skill", "Print or install the Navop Agent Skill"],
  ["tool", "Access a low-level Navop host tool"],
  ["tools", "List tools reported by the running Navop host"],
  ["schema", "Read one live host tool schema"],
  ["call", "Call one live host tool"],
];

export function rootHelp(): string {
  return `Usage: navop <command> [options]\n\nOperate tools exposed by a running Navop desktop application or an on-demand navop-server.\n\nCommands:\n${DOMAINS.map(([name, summary]) => `  ${name.padEnd(16)}${summary}`).join("\n")}\n\nGlobal options:\n  --backend <mode>  Select auto (default), desktop, or on-demand server\n  --discovery <path>  Use an explicit discovery file for desktop mode\n  --json              Emit a stable JSON response\n  --timeout <ms>      Request timeout; raise it if an approval dialog needs longer\n  -h, --help          Show help\n  -V, --version       Show version\n`;
}

export function commandHelp(path: string[]): string {
  const special = specialHelp(path);
  if (special) return special;
  const children = commandChildren(path);
  const exact = DOMAIN_COMMANDS.find((candidate) => candidate.path.join(" ") === path.join(" "));
  if (exact) {
    return `Usage: navop ${path.join(" ")} [options]\n\n${exact.summary}.\n\nOptions are validated against the schema exposed by the running Navop application.\n  --backend <mode>  Select auto (default), desktop, or on-demand server\n  --json              Emit a stable JSON response\n  --discovery <path>  Use an explicit discovery file for desktop mode\n  --timeout <ms>      Request timeout; raise it if an approval dialog needs longer\n  -h, --help          Show help\n`;
  }
  const direct = new Map<string, string>();
  for (const candidate of children) {
    const name = candidate.path[path.length];
    if (name) direct.set(name, candidate.summary);
  }
  if (direct.size === 0) return rootHelp();
  return `Usage: navop ${path.join(" ")} <command> [options]\n\nCommands:\n${[...direct].map(([name, summary]) => `  ${name.padEnd(16)}${summary}`).join("\n")}\n`;
}

function specialHelp(path: string[]): string | undefined {
  const key = path.join(" ");
  const values: Record<string, string> = {
    status: "Usage: navop status [--backend auto|desktop|server] [--json] [--discovery <path>] [--timeout <ms>]\n",
    skill: "Usage: navop skill print|install [--target codex|agents] [--scope user|project] [--force]\n",
    tool: "Usage: navop tool list|schema <tool>|call <tool> [--arguments <json>|--file <path>|--stdin]\n",
  };
  return values[key];
}

export function allCommandPaths(): string[] {
  return DOMAIN_COMMANDS.map((command) => command.path.join(" "));
}

export function schemaHelp(path: string[], summary: string, schema: any, fixed: Record<string, unknown> = {}): string {
  const required = new Set<string>(schema.required ?? []);
  const properties = Object.entries<any>(schema.properties ?? {}).filter(([name]) => fixed[name] === undefined);
  const lines = properties.map(([name, property]) => {
    const flag = `--${name.replaceAll("_", "-")}`;
    const type = schemaType(property);
    const marker = required.has(name) ? " (required)" : "";
    const choices = property.enum ? ` [${property.enum.join("|")}]` : "";
    return `  ${`${flag} <${type}>`.padEnd(28)}${property.description ?? ""}${choices}${marker}`.trimEnd();
  });
  return `Usage: navop ${path.join(" ")} [options]\n\n${summary}.\n\nOptions:\n${lines.join("\n")}\n  --backend <mode>            Select auto (default), desktop, or on-demand server\n  --json                      Emit a stable JSON response\n  --discovery <path>          Use an explicit discovery file for desktop mode\n  --timeout <ms>              Request timeout; raise it if an approval dialog needs longer\n  -h, --help                  Show help\n`;
}

function schemaType(property: any): string {
  const type = Array.isArray(property.type) ? property.type.find((value: string) => value !== "null") : property.type;
  if (type === "integer") return "integer";
  if (type === "number") return "number";
  if (type === "boolean") return "boolean";
  if (type === "array") return property.items?.type ?? "value";
  if (type === "object") return "json";
  return "string";
}
