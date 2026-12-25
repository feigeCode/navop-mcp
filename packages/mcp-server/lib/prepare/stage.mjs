import fs from 'node:fs';
import path from 'node:path';
import {
  LAUNCHER_PATH,
  LICENSE_FILES,
  LICENSE_SOURCE_DIR,
  PACKAGE_ROOT,
  PLATFORMS,
  USAGE,
} from './constants.mjs';
import { assertSafeOutputDirectory, resolveBinaryInput } from './paths.mjs';
import { validateSources } from './validate.mjs';

function validateOptions(platform, output, serverRoot) {
  if (!platform) {
    throw new Error(`--platform is required. ${USAGE}`);
  }
  if (platform !== 'root' && !Object.hasOwn(PLATFORMS, platform)) {
    throw new Error(
      `unknown platform "${platform}". Expected root or one of: ${Object.keys(PLATFORMS).join(', ')}`,
    );
  }
  if (!output) {
    throw new Error(`--output is required. ${USAGE}`);
  }
  if (!serverRoot) {
    throw new Error(`--server-root is required. ${USAGE}`);
  }
}

function addPlanFile(plan, source, destination, label, mode) {
  let stat;
  try {
    stat = fs.statSync(source);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new Error(`${label} does not exist: ${source}`);
    }
    throw new Error(`cannot access ${label} ${source}: ${error.message}`);
  }
  if (!stat.isFile()) {
    throw new Error(`${label} is not a file: ${source}`);
  }
  const entry = { source, destination };
  if (mode !== undefined) {
    entry.mode = mode;
  }
  plan.push(entry);
}

function addLicensePlan(plan, packageRoot) {
  for (const name of LICENSE_FILES) {
    addPlanFile(
      plan,
      path.join(packageRoot, LICENSE_SOURCE_DIR, name),
      name,
      `license file ${name}`,
    );
  }
}

function addDistDirectory(plan, directory, relativeDir) {
  const entries = fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    const source = path.join(directory, entry.name);
    const relative = path.join(relativeDir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`dist entry must not be a symlink: ${source}`);
    }
    if (entry.isDirectory()) {
      addDistDirectory(plan, source, relative);
    } else if (entry.isFile()) {
      if (relative !== LAUNCHER_PATH) {
        addPlanFile(plan, source, relative, 'dist file');
      }
    } else {
      throw new Error(`dist entry is not a regular file: ${source}`);
    }
  }
}

function addDistPlan(plan, packageRoot) {
  const distDir = path.join(packageRoot, 'dist');
  let stat;
  try {
    stat = fs.lstatSync(distDir);
  } catch (error) {
    throw new Error(
      `dist build output does not exist: ${distDir} (run npm run build --workspace @navop/mcp-server)`,
    );
  }
  if (!stat.isDirectory()) {
    throw new Error(`dist build output is not a directory: ${distDir}`);
  }
  addDistDirectory(plan, distDir, 'dist');
}

function buildRootPlan(packageRoot) {
  const plan = [];
  addPlanFile(plan, path.join(packageRoot, 'package.json'), 'package.json', 'root package.json');
  addPlanFile(plan, path.join(packageRoot, LAUNCHER_PATH), LAUNCHER_PATH, 'launcher', 0o755);
  addDistPlan(plan, packageRoot);
  addPlanFile(plan, path.join(packageRoot, 'README.md'), 'README.md', 'root README.md');
  addLicensePlan(plan, packageRoot);
  return plan;
}

function buildPlatformPlan({ platform, binaryPath, packageRoot }) {
  const definition = PLATFORMS[platform];
  const plan = [];
  addPlanFile(
    plan,
    path.join(packageRoot, 'platforms', platform, 'package.json'),
    'package.json',
    `platform package.json for ${platform}`,
  );
  addPlanFile(plan, binaryPath, path.join('bin', definition.binary), 'binary', 0o755);
  addLicensePlan(plan, packageRoot);
  return plan;
}

function applyPlan(outputPath, plan) {
  fs.rmSync(outputPath, { recursive: true, force: true });
  fs.mkdirSync(outputPath, { recursive: true });
  for (const entry of plan) {
    const destination = path.join(outputPath, entry.destination);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(entry.source, destination);
    if (entry.mode !== undefined) {
      fs.chmodSync(destination, entry.mode);
    }
  }
}

export function prepare({
  platform,
  binary,
  output,
  npmRoot = PACKAGE_ROOT,
  serverRoot,
} = {}) {
  validateOptions(platform, output, serverRoot);
  const resolvedNpmRoot = path.resolve(npmRoot);
  const resolvedServerRoot = path.resolve(serverRoot);
  const outputPath = path.resolve(output);
  assertSafeOutputDirectory(outputPath, resolvedNpmRoot);
  assertSafeOutputDirectory(outputPath, resolvedServerRoot, 'server root');
  const { root, platformPackages } = validateSources(resolvedNpmRoot, resolvedServerRoot);
  const binaryPath = platform === 'root' ? null : resolveBinaryInput(binary, outputPath, platform);
  const plan =
    platform === 'root'
      ? buildRootPlan(resolvedNpmRoot)
      : buildPlatformPlan({ platform, binaryPath, packageRoot: resolvedNpmRoot });
  applyPlan(outputPath, plan);
  return {
    platform,
    output: outputPath,
    version: root.version,
    platformPackage: platformPackages[platform],
  };
}
