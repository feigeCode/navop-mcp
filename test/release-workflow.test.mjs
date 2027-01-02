import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function workflow(name) {
  return readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");
}

test("server builds reuse the shared Release workflow for publication", () => {
  const server = workflow("navop-server-npm.yml");
  const release = workflow("release.yml");

  assert.match(server, /uses: \.\/\.github\/workflows\/release\.yml/);
  assert.match(server, /publish_server: true/);
  assert.match(server, /server_npm_tag:/);
  assert.doesNotMatch(server, /npm publish/);

  const callerPublish = server.slice(server.indexOf("  publish:\n"));
  assert.match(
    callerPublish,
    /permissions:\n      contents: read\n      id-token: write\n    uses: \.\/\.github\/workflows\/release\.yml/,
  );

  assert.match(release, /workflow_call:/);
  assert.match(release, /publish-server:/);
  assert.match(release, /inputs\.publish_server/);
  assert.match(release, /npm stage publish/);
  assert.match(release, /if: \$\{\{ !inputs\.publish_server \}\}/);
  assert.match(release, /id: verify-server-packages/);
  assert.ok(release.includes('echo "npm_tag=$NPM_TAG" >> "$GITHUB_OUTPUT"'));
  assert.ok(release.includes('NPM_TAG: ${{ steps.verify-server-packages.outputs.npm_tag }}'));
});

test("package publication uses staged publishing with human approval", () => {
  const release = workflow("release.yml");
  const publish = release.slice(release.indexOf("  publish:\n"), release.indexOf("  publish-server:\n"));

  assert.match(publish, /node-version: '24'/);
  assert.doesNotMatch(publish, /npm publish/);
  assert.equal(publish.match(/npm stage publish/g)?.length, 3);
});

test("server publication uses staged publishing with human approval", () => {
  const release = workflow("release.yml");
  const server = release.slice(release.indexOf("  publish-server:\n"));

  assert.match(server, /node-version: '24'/);
  assert.match(server, /npm stage publish "\$directory" --access public --tag "\$NPM_TAG" --provenance/);
  assert.doesNotMatch(server, /npm publish "\$directory"/);
});

test("release installs do not require unpublished optional platform packages", () => {
  for (const name of ["ci.yml", "release.yml", "navop-server-npm.yml"]) {
    const contents = workflow(name);
    assert.doesNotMatch(contents, /npm ci(?:\s|$)/, name);
    assert.match(contents, /npm install --ignore-scripts(?! --omit=optional)/, name);
  }
});

test("server e2e builds the CLI and MCP entry points it executes", () => {
  const contents = workflow("navop-server-npm.yml");
  const stage = contents.slice(
    contents.indexOf("      - name: Stage npm packages"),
    contents.indexOf("      - name: Test real npm launcher and Rust stdio"),
  );

  assert.match(stage, /^          npm run build$/m);
  assert.ok(contents.includes("packages/mcp-server/dist/navop-mcp-server.js"));
});

test("platform package inspection uses Bash for RUNNER_TEMP paths", () => {
  const contents = workflow("navop-server-npm.yml");
  assert.match(
    contents,
    /      - name: Verify staged platform package\n        shell: bash\n        run: npm pack --dry-run --json /,
  );
});
