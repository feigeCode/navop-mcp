# Navop JavaScript packages

This repository publishes focused packages for integrating with Navop, either through a running desktop application or through the standalone headless `navop-server` process:

| Package | Role | Executable |
| --- | --- | --- |
| `@navop/client` | Shared discovery and authenticated MCP transport | none |
| `@navop/cli` | Terminal commands and bundled Agent Skill | `navop` |
| `@navop/mcp` | MCP stdio bridge for the desktop runtime | `mcp`, `navop-mcp` |
| `@navop/mcp-server` | Standalone MCP server launcher and platform binaries | `navop-server` |

The first three packages keep their own synchronized release line. `@navop/mcp-server` follows the Rust `navop-server` version independently, with exact-version platform packages. Keep the layers separate: use the CLI/Skill for terminal-driven Agents, the MCP bridge for the desktop runtime, and the server package when no desktop process is required.

## Requirements

For desktop-backed use of `@navop/client`, `@navop/cli`, and `@navop/mcp`:

- Node.js 20 or newer.
- A running Navop desktop application.
- **Settings > General > MCP > MCP Server** enabled in Navop.
- The required groups enabled under **Settings > General > Tool Exposure**.
- Any connection or terminal session required by the selected operation opened in Navop.

`@navop/mcp-server` and the on-demand server modes require no desktop process. Desktop requirements apply only when the desktop backend is selected or discovered by `--backend auto`.

## CLI and Skill

The Skill keeps a compact workflow in the Agent context. It discovers status, command help, and live schemas only when needed instead of registering the complete MCP tool catalog on every turn. This can reduce repeated context and tool-definition Token overhead; the result depends on the client and exposed tool count. The CLI still uses Navop's authenticated loopback Public MCP runtime, so host-controlled Tool Exposure, permissions, approvals, sessions, results, and auditing remain in force.

```bash
npm install -g @navop/cli@latest
navop --help
navop status --json
navop connections list --json
navop tool list --json
navop tool schema <tool-name> --json
```

Prefer the domain commands listed by `navop --help`. `navop tool call` is the low-level fallback for a host tool that has no matching domain command.

Representative resource commands use IDs returned by Navop:

```bash
navop ssh exec --target <ssh-session-id> --command 'uname -a' --json
navop sftp list --connection <ssh-connection-id-or-name> --path /var/log --json
navop redis get --connection-id <redis-connection-id-or-name> --key app:status --json
navop mongo find --connection-id <mongo-session-id> --database app --collection users --filter '{"active":true}' --limit 20 --json
navop db query --connection <database-connection-id-or-name> --sql 'SELECT 1' --json
navop db exec --connection <database-connection-id-or-name> --database app --sql 'CREATE TABLE IF NOT EXISTS example (id BIGINT PRIMARY KEY)' --json
navop terminal read --target <terminal-session-id> --lines 80 --json
```

Use `db query` for read-only SQL and `db exec` for DDL, DML, scripts, and other write-capable SQL. Do not substitute `navop tool call db.exec` when `navop db exec` is available. Mutation permission and approval are controlled by the running Navop host.

For a tool without a domain command:

```bash
navop tool call <tool-name> --arguments '<json-object-matching-live-schema>' --json
```

The CLI is a global command. Check the registry and update the installed package when needed:

```bash
npm view @navop/cli version
navop --version
npm update -g @navop/cli
navop status --json
```

## Standalone MCP server

Use `@navop/mcp-server` when the MCP client should start the Rust headless host directly instead of connecting to a running desktop application. Replace `<version>` with an exact published version:

```bash
npm install -g @navop/mcp-server@<version>
navop-server init
navop-server connections import ./connection.json
navop-server
```

With no arguments the launcher runs `navop-server mcp --stdio`; other arguments are forwarded unchanged. It uses the normal Navop profile unless `NAVOP_DATA_DIR` or `--data-dir` explicitly selects another one. Set `NAVOP_MASTER_KEY_FILE` for unattended initialization or use a desktop profile with a compatible remembered key.

The package installs only the platform binary matching the current OS and CPU through `optionalDependencies`. There is no postinstall download and no desktop bridge. See `packages/mcp-server/README.md` for client configuration, profile compatibility, permissions, and release instructions.

## On-demand server mode for navop-cli

`navop-cli` can start the server automatically for each command, so no `navop-server serve` process, discovery file, or manual lifecycle management is needed. Install both packages and ensure `navop-server` is on `PATH` (or set `NAVOP_MCP_SERVER_BINARY`):

```bash
npm install -g @navop/cli@<cli-version> @navop/mcp-server@<server-version>

navop status --backend server --json
navop connections list --backend server --json
navop db query --backend server --target sample --sql 'SELECT 1' --json
```

The CLI starts `navop-server mcp --stdio` on demand, forwards the current environment, and performs bounded child cleanup after the request so no server process is left running. The default `--backend auto` uses a live desktop endpoint first and starts the server only when desktop discovery/runtime is unavailable. Use `--backend desktop` to require the desktop runtime, `--backend server` to require on-demand stdio, and `--discovery` to select a specific desktop endpoint (allowed in auto/desktop modes).

If several commands need to share one long-running server or tracked background jobs, use `navop-server serve` and set `NAVOP_MCP_DISCOVERY` to the generated discovery file instead. On-demand mode intentionally creates a fresh server process for each command.

## MCP bridge

Use `@navop/mcp` when the consuming client expects an MCP stdio server. The default `--backend auto` uses a live desktop endpoint first and starts an on-demand `navop-server` when the desktop runtime is unavailable. Use `--backend desktop` or `--backend server` to require a specific backend. The bridge has no domain CLI and emits only MCP JSON-RPC on stdout:

```bash
# Automatic desktop-first selection:
npx -y @navop/mcp@<version>

# Explicit desktop discovery (never falls back to the server):
npx -y @navop/mcp@<version> --backend desktop --discovery /path/to/navop/public-mcp.json

# Explicit on-demand server:
npx -y @navop/mcp@<version> --backend server
```

For explicit server mode, set `NAVOP_MCP_SERVER_BINARY` when the native binary is not installed through `@navop/mcp-server` or available on `PATH`. Both CLI and MCP auto modes select a backend only during connection startup; they never switch backends after a desktop connection or tool failure.

## Host authority

The running Navop host defines the available tools, schemas, annotations, Tool Exposure groups, permission mode, connections, sessions, resource identifiers, results, and business errors. These packages do not carry a static copy of the complete host catalog and do not bypass host security boundaries.
