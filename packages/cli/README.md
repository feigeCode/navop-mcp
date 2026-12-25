# @navop/cli

Terminal CLI and bundled Agent Skill for operating resources exposed by a running Navop desktop application or an on-demand headless `navop-server`.

Install the CLI globally, then use the `navop` executable:

```bash
npm install -g @navop/cli@latest
navop --help
navop status --json
```

## Backend selection

The default `--backend auto` prefers a live desktop MCP endpoint. When desktop discovery/runtime is unavailable, it starts `navop-server mcp --stdio` for the command and performs bounded child cleanup afterward; no persistent process or discovery file is required.

```bash
# Desktop when running, otherwise on-demand server:
navop status --json
navop db query --target sample --sql 'SELECT 1' --json

# Require one backend explicitly:
navop status --backend desktop --json
navop status --backend server --json
```

Server mode needs a compatible `@navop/mcp-server` installation or a native `navop-server` binary on `PATH`. Set `NAVOP_MCP_SERVER_BINARY` to override binary resolution. Desktop mode accepts `--discovery <path>` or `NAVOP_MCP_DISCOVERY`.

Auto selects a backend only during connection startup. It never switches backends after a desktop connection succeeds or after a tool, permission, or protocol failure. Each on-demand command uses a fresh server process; use `navop-server serve` when multiple commands must share a long-running process and tracked background jobs.

The CLI discovers live tools and schemas from the selected Navop host. The host remains authoritative for Tool Exposure, permissions, approvals, connection/session IDs, results, and auditing. SSH, SFTP, terminal, database, Redis, and MongoDB behavior stays in the host; this package only maps command-line arguments to host schemas.

Check and update the installed client with npm:

```bash
npm view @navop/cli version
npm update -g @navop/cli
navop --version
navop status --json
```

The bundled `navop` Skill requires this global CLI and explains how to keep a compact command workflow in Agent context instead of carrying the complete MCP tool catalog in every turn.
