# Dynamic command discovery

All Agent calls include `--json`. The default `--backend auto` uses a live desktop endpoint first and otherwise starts an on-demand `navop-server`. Add `--backend desktop` or `--backend server` only when the user explicitly requires one host. Add `--discovery <path>` only when the user or host supplies an explicit desktop discovery file. Set `NAVOP_MCP_SERVER_BINARY` for a custom native server binary.

The running Navop host is authoritative for tool names, descriptions, annotations, and input schemas:

```bash
navop status --json
navop --help
navop tool list --json
navop tool schema <tool-name> --json
```

`navop tool list` prints the names the host advertises on the wire, where the internal dotted tool ids are folded to function-calling safe names (`sftp.upload` becomes `sftp_upload`). Domain commands, `navop tool schema`, and `navop tool call` accept either spelling; use the exact name reported by `navop tool list` when a host reports a collision-suffixed name such as `sftp_upload_2`.

Prefer the domain command shown by `navop --help`. Use the low-level tool call only when no matching domain command exists or its mapping cannot represent the live schema:

```bash
navop tool call <tool-name> --arguments '<json-object-matching-live-schema>' --json
```

## Representative Bash commands

First discover the connection or session IDs with the live host tools. Replace every placeholder with an ID returned by Navop, and inspect the domain help/schema before executing:

```bash
navop connections list --json
navop connections sessions --json

navop ssh exec \
  --target <ssh-session-id> \
  --command 'uname -a' \
  --json

navop sftp list \
  --connection <ssh-connection-id-or-name> \
  --path /var/log \
  --json

navop redis get \
  --connection-id <redis-connection-id-or-name> \
  --key app:status \
  --json

navop mongo find \
  --connection-id <mongo-session-id> \
  --database app \
  --collection users \
  --filter '{"active":true}' \
  --limit 20 \
  --json

navop db query \
  --connection <database-connection-id-or-name> \
  --sql 'SELECT 1' \
  --json

navop db exec \
  --connection <database-connection-id-or-name> \
  --database app \
  --sql 'CREATE TABLE IF NOT EXISTS example (id BIGINT PRIMARY KEY)' \
  --json

navop terminal read \
  --target <terminal-session-id> \
  --lines 80 \
  --json
```

For SQL, use `db query` only for read-only statements and `db exec` for DDL, DML, scripts, and other write-capable SQL. Do not use `tool call db.exec` when the `db exec` domain command is available, and do not pass onetcli-only flags such as `--allow-write` to the `navop` CLI. Navop's live permission mode and approval flow govern mutations.

These are convenience mappings, not a promise that every host exposes every domain. When a convenience command is absent or does not match the live schema, use `tool list`, `tool schema`, and `tool call`.

Compatibility aliases are available for low-level discovery and fallback calls:

```bash
navop tools --json
navop schema <tool-name> --json
navop call <tool-name> --arguments '<json-object>' --json
```
