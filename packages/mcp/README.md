# @navop/mcp

MCP stdio bridge for a running Navop desktop application or an on-demand headless `navop-server`. This package is intentionally limited to the MCP transport boundary; install `@navop/cli` for terminal commands and the bundled Agent Skill.

The default `--backend auto` uses a live desktop endpoint first and starts `navop-server mcp --stdio` only when desktop discovery/runtime is unavailable. Use `--backend desktop` to require discovery or `--backend server` to require on-demand stdio.

```bash
# Automatic desktop-first selection:
npx -y @navop/mcp@latest

# Explicit desktop endpoint without server fallback:
npx -y @navop/mcp@latest --backend desktop --discovery /path/to/navop/public-mcp.json

# Explicit on-demand server:
npx -y @navop/mcp@latest --backend server
```

Server mode resolves the native binary through `@navop/mcp-server` or `NAVOP_MCP_SERVER_BINARY`; on POSIX it can also find `navop-server` on `PATH`. On Windows, install `@navop/mcp-server` or set the native `.exe` path explicitly instead of relying on an npm `.cmd` shim.

The bridge keeps stdout pure MCP JSON-RPC data and writes diagnostics to stderr. Backend selection happens only during connection startup; it does not fall back after a desktop connection or tool failure. Transport authentication, Tool Exposure, permissions, approvals, sessions, results, and audit boundaries remain with the selected host.
