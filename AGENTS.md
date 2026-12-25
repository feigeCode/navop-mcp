@/Users/hufei/.codex/RTK.md

## Project rules

- Prefix shell commands with `rtk`.
- Use TDD for CLI, MCP transport, discovery, Skill, and public output contract changes.
- Keep `navop` and `navop-mcp` as independent executable entry points in one npm package.
- Do not implement terminal, SSH, database, Redis, or SFTP business logic in TypeScript; call the authenticated Navop MCP runtime.
- Keep stdout pure MCP data in `navop-mcp` mode.
- Publish only exact package versions and never generate `latest`, wildcard, caret, or tilde launch specifications.
- Keep `@navop/mcp-server` on the Rust `navop-server` release line, independently of `@navop/client`, `@navop/cli`, and `@navop/mcp`; pin every server platform package to the exact same server version.
- Build server release binaries from an explicit navop tag or commit and verify `navop-server --version` before publishing. Server artifacts are published through the shared `release.yml` workflow; do not duplicate npm publication logic in the build workflow.
- Keep `--backend auto` as the CLI default: use a live desktop endpoint first and start on-demand stdio only when desktop discovery/runtime is unavailable. `desktop` and `server` remain explicit overrides; never fall back after a desktop connection succeeds or after tool/permission failures.
- Run `npm run check`, `npm pack --dry-run`, and clean-install bin verification before release.
