# @navop/mcp-server

Node launcher for the standalone Navop MCP server (`navop-server`), shipped as a single `navop-server` executable command.

This package is different from `@navop/mcp`:

- `@navop/mcp` is the Navop **desktop bridge** and requires the Navop desktop app.
- `@navop/mcp-server` is a **standalone service**. It starts the Rust `navop-server` binary in its own process without a desktop session, GPUI, display server or desktop bridge, and shares the existing Navop profile on disk.

The npm package contains only the Node launcher and its small resolver/run helpers. Rust binaries are delivered by platform-specific `optionalDependencies` (for example `@navop/mcp-server-linux-x64`). There is no `postinstall` script and no additional binary download at install or startup time; npm still downloads the published package and its matching platform package normally. The package version is independent from the `@navop/client`, `@navop/cli` and `@navop/mcp` packages in the same repository.

## Supported platforms

`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `win32-x64`, `win32-x86` (npm `cpu: ia32`).

## Launcher behavior

- With no arguments, `navop-server` runs the Rust binary as `mcp --stdio` for MCP clients over stdio.
- With arguments, they are forwarded unchanged. For example `navop-server --data-dir /srv/navop init` or `navop-server connections list`.
- stdin/stdout/stderr are inherited, so stdout is reserved for JSON-RPC and launcher errors are written only to stderr.
- Child exit codes and terminating signals are propagated to the caller.
- For local development or testing only, set `NAVOP_MCP_SERVER_BINARY` to an explicit `navop-server` binary path. Production installs resolve the platform package from `optionalDependencies`.

The package also exports `resolveServerBinary` and `runServer` for future server backends. The existing `navop` CLI and `@navop/mcp` bridge support `--backend auto|desktop|server`: auto prefers a live desktop endpoint and otherwise starts this server on demand; explicit server mode uses stdio without discovery or a persistent process.

## Profile and secret key

The npm launcher does not set a private `NAVOP_DATA_DIR`; the Rust server uses Navop's normal default profile resolution.

- Reuse the existing Navop default profile, including `config/one-hub.db`, optional `config/server.toml`, installed database drivers and `state/key_verification`.
- Provide the existing profile password through `NAVOP_MASTER_KEY_FILE`, a UTF-8 file provisioned separately (for example by a secret manager). A single trailing newline is removed. Keep this file outside the profile directory and readable only by the service account.
- Server startup verifies and unlocks the key in memory. When `NAVOP_MASTER_KEY_FILE` is set, that key file is preferred. Without it, the server reads the shared `settings.json` key backend and attempts the remembered desktop key. Interactive startup-unlock policy disables this fallback; missing or incorrect keys fail closed.
- To target another existing profile explicitly, pass `--data-dir DIR` or set `NAVOP_DATA_DIR` yourself; both are forwarded/inherited unchanged. Do not point this package at a new empty directory unless you intentionally want to initialize a separate profile.
- The server opens the profile database read-only for normal MCP startup and refuses migration mismatches. Only explicit commands such as `init` or `connections import` write profile records.

## First run without the desktop app

Provision a private key file, then create the shared profile and import a connection. Use the same exact package version for every command:

```sh
export NAVOP_MASTER_KEY_FILE=/run/secrets/navop-master-key
npx -y @navop/mcp-server@0.29.0-beta.2 init
npx -y @navop/mcp-server@0.29.0-beta.2 connections import ./connection.json
```

This creates a Navop-compatible profile in the normal default location. A desktop app installed later can open it with the same master password. Keep the key file available to the MCP client through `env`, as shown below.

## Version matching

Always pin an exact version and keep these versions identical:

- the `@navop/mcp-server` launcher package;
- every `@navop/mcp-server-<platform>` optional dependency (pinned to the exact version, never a range);
- the Navop version that created or last migrated the shared profile (the server fails on a migration-set mismatch).

Do not use `latest` in MCP client configuration. Example for `0.29.0-beta.2`:

```json
{
  "mcpServers": {
    "navop-server": {
      "command": "npx",
      "args": ["-y", "@navop/mcp-server@0.29.0-beta.2"],
      "env": {
        "NAVOP_MASTER_KEY_FILE": "/run/secrets/navop-master-key"
      }
    }
  }
}
```

No arguments are needed in the MCP config: the launcher defaults to `mcp --stdio` and inherits stdio. Add `NAVOP_DATA_DIR` to `env` only if you intentionally use a non-default existing profile.

For a fixed global installation:

```sh
npm install --global @navop/mcp-server@0.29.0-beta.2
navop-server                                   # defaults to mcp --stdio
navop-server --data-dir /srv/navop init
navop-server connections list
```

Initialization and connection import work as with the standalone `navop-server` binary; see the `apps/navop-server/README.md` document in the [Navop repository](https://github.com/feigeCode/navop) for policy, drivers and tool details.

## Build and release

The source for this package and its release scripts lives in the [navop-mcp repository](https://github.com/feigeCode/navop-mcp) under `packages/mcp-server`. The Rust server source lives in the [Navop repository](https://github.com/feigeCode/navop) under `apps/navop-server`.

```sh
# From a navop-mcp checkout:
npm install
npm run build --workspace @navop/mcp-server
npm test --workspace @navop/mcp-server

# Keep root, platform packages and optionalDependencies on one exact version:
node packages/mcp-server/sync-version.mjs 0.29.0-beta.2

# Stage a publishable platform package with the built Rust binary:
node packages/mcp-server/prepare.mjs \
  --platform linux-x64 \
  --binary /path/to/navop/target/release/navop-server \
  --output /path/to/stage/linux-x64 \
  --server-root /path/to/navop

# Stage the root launcher package:
node packages/mcp-server/prepare.mjs \
  --platform root \
  --output /path/to/stage/root \
  --server-root /path/to/navop
```

`prepare.mjs` validates package metadata, the exact platform dependency pins, the server `Cargo.toml` version and the source licenses before cleaning the output directory. Staging includes `LICENSE-APACHE` and `NAVOP_LICENSE` at the package root.

Releases are built and tested by the `Navop Server npm` workflow in `navop-mcp`. After the six platform artifacts pass validation, publication is delegated to the shared `release.yml` workflow via `workflow_call`; the same file continues to publish `@navop/client`, `@navop/cli`, and `@navop/mcp` independently. Manual dispatch accepts a `server_ref` selecting the Navop server source tag, branch, or commit; when omitted, it uses the source tag `v<version>`. For a tag-driven release, create `v<version>` in `feigeCode/navop` for the Rust source and `navop-server-v<version>` in `feigeCode/navop-mcp` to start packaging. The npm package and Cargo package versions must match. Manual dispatch with `publish=false` runs the full build and packaging checks without publishing.

## License

This package is distributed under `Apache-2.0 AND LicenseRef-Navop`. See `LICENSE-APACHE` and `NAVOP_LICENSE` included in the package.
