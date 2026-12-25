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

  assert.match(release, /workflow_call:/);
  assert.match(release, /publish-server:/);
  assert.match(release, /inputs\.publish_server/);
  assert.match(release, /npm publish/);
  assert.match(release, /!inputs\.publish_server/);
});
