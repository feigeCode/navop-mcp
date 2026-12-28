# JSON and errors

Successful `--json` output:

```json
{"ok":true,"result":{}}
```

Failed `--json` output:

```json
{"ok":false,"code":"...","message":"...","details":{}}
```

Exit codes:

- `0`: success
- `2`: invalid CLI arguments or an existing Skill target
- `3`: desktop discovery/runtime or on-demand server startup is unavailable
- `4`: discovery or MCP protocol error
- `5`: requested Navop tool is not exposed by the selected host
- `6`: tool failure, permission denial, or approval rejection
- `8`: timeout
- `9`: connection closed
- `10`: approval timed out

For exit `3`, inspect whether desktop or server startup failed. For a desktop-only request, ask the user to start Navop and enable **Settings > General > MCP > MCP Server**. For automatic or explicit server mode, check `navop-server --version`, install `@navop/mcp-server` if needed, set `NAVOP_MCP_SERVER_BINARY` for a custom binary, and verify that the shared profile can be unlocked. Do not tell the user to start the desktop app when an on-demand server already succeeds.

For exit `5`, report the exact missing tool and run `navop status --json` to inspect `result.backend`. Desktop tools may be enabled under **Settings > General > Tool Exposure**; headless tools depend on `server.toml` and connection AI permissions. Open or configure the relevant connection/session on the selected host.

For exit `6`, report the denial or tool error; never bypass it. For exits `8` or `9`, retry read-only discovery when appropriate, but do not retry mutations automatically. For exit `10`, report that approval timed out and ask the user to review the request again; never bypass approval.
