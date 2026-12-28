# Safe workflows

## Discover a target

1. Run `navop status --json` and inspect `result.backend`. A server backend with `discovery: null` is valid.
2. Run `navop tool list --json` and identify a host-provided read-only resource or session discovery tool. Do not assume desktop-only terminal/session tools exist on the server.
3. Run `navop tool schema <tool-name> --json`.
4. Call that discovery tool and use only an ID returned by Navop.

Never infer an ID from a title, hostname, tab label, or earlier conversation.

## Choose an operation

Use live tool annotations and descriptions. Prefer a tool with `readOnlyHint=true` before a mutating tool. Inspect the live input schema instead of relying on remembered flags or examples.

If a call returns a command, job, or continuation ID, discover matching status/output methods from `tool list`; do not rerun the original mutation merely to retrieve its result.
