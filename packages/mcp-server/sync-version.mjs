#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PACKAGE_ROOT,
  PLATFORM_PACKAGE_PREFIX,
  PLATFORMS,
  ROOT_PACKAGE_NAME,
} from './lib/prepare/constants.mjs';

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const PLATFORM_NAMES = Object.keys(PLATFORMS);
const OPTIONAL_NAMES = PLATFORM_NAMES.map((platform) => `${PLATFORM_PACKAGE_PREFIX}${platform}`);
const USAGE = `Usage:
  node sync-version.mjs <version>
  node sync-version.mjs --version <version>`;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (argument === '--version') {
      if (index + 1 >= argv.length) {
        throw new Error('missing value for --version');
      }
      setVersion(options, argv[index + 1]);
      index += 1;
      continue;
    }
    const match = /^--version=(.*)$/.exec(argument);
    if (match) {
      setVersion(options, match[1]);
      continue;
    }
    if (argument.startsWith('-')) {
      throw new Error(`unknown argument "${argument}". ${USAGE}`);
    }
    setVersion(options, argument);
  }
  return options;
}

function setVersion(options, version) {
  if (options.version !== undefined) {
    throw new Error(`duplicate version argument. ${USAGE}`);
  }
  options.version = version;
}

function readJson(file, label) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${label} ${file}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`cannot parse ${label} ${file}: ${error.message}`);
  }
}

function validateOptionalDependencies(root, errors) {
  const optional = root.optionalDependencies;
  if (!optional || typeof optional !== 'object' || Array.isArray(optional)) {
    errors.push('root package optionalDependencies must be an object');
    return;
  }
  for (const packageName of OPTIONAL_NAMES) {
    if (!Object.hasOwn(optional, packageName)) {
      errors.push(`root optionalDependencies is missing ${packageName}`);
    } else if (typeof optional[packageName] !== 'string' || optional[packageName].length === 0) {
      errors.push(`root optionalDependencies["${packageName}"] must be a non-empty string`);
    }
  }
  for (const packageName of Object.keys(optional)) {
    if (!OPTIONAL_NAMES.includes(packageName)) {
      errors.push(`root optionalDependencies contains unexpected package "${packageName}"`);
    }
  }
}

function validateRootPackage(root, errors) {
  if (root.name !== ROOT_PACKAGE_NAME) {
    errors.push(`root package name must be "${ROOT_PACKAGE_NAME}" (found "${root.name}")`);
  }
  if (root.type !== 'module') {
    errors.push(`root package type must be "module" (found "${root.type}")`);
  }
  if (typeof root.version !== 'string' || root.version.length === 0) {
    errors.push('root package version must be a non-empty string');
  }
  validateOptionalDependencies(root, errors);
}

function validatePlatformPackage(platform, pkg, errors) {
  const expectedName = `${PLATFORM_PACKAGE_PREFIX}${platform}`;
  if (pkg.name !== expectedName) {
    errors.push(
      `platform package platforms/${platform} must be named "${expectedName}" (found "${pkg.name}")`,
    );
  }
  if (typeof pkg.version !== 'string' || pkg.version.length === 0) {
    errors.push(`platform package ${expectedName} version must be a non-empty string`);
  }
}

function loadPackageState(packageRoot) {
  const errors = [];
  const rootPath = path.join(packageRoot, 'package.json');
  const root = readJson(rootPath, 'root package');
  validateRootPackage(root, errors);
  const platforms = Object.entries(PLATFORMS).map(([platform]) => {
    const file = path.join(packageRoot, 'platforms', platform, 'package.json');
    const pkg = readJson(file, `platform package ${platform}`);
    validatePlatformPackage(platform, pkg, errors);
    return { platform, file, pkg };
  });
  if (errors.length > 0) {
    throw new Error(`invalid package state:\n- ${errors.join('\n- ')}`);
  }
  return { rootPath, root, platforms };
}

function assertVersion(version) {
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version) || version === 'latest') {
    throw new Error(
      `invalid version "${version}": expected an exact semver version such as 0.29.0-beta.2`,
    );
  }
}

function writeManifests(writes) {
  const originals = new Map(writes.map(({ file }) => [file, fs.readFileSync(file, 'utf8')]));
  const written = [];
  try {
    for (const write of writes) {
      fs.writeFileSync(write.file, write.content);
      written.push(write.file);
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const file of written) {
      try {
        fs.writeFileSync(file, originals.get(file));
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
      }
    }
    if (rollbackErrors.length > 0) {
      throw new Error(`${error.message}; rollback failed: ${rollbackErrors.join('; ')}`);
    }
    throw error;
  }
}

export function syncVersion(version, { packageRoot = PACKAGE_ROOT } = {}) {
  assertVersion(version);
  const { rootPath, root, platforms } = loadPackageState(packageRoot);
  root.version = version;
  root.optionalDependencies = Object.fromEntries(OPTIONAL_NAMES.map((name) => [name, version]));
  for (const entry of platforms) {
    entry.pkg.version = version;
  }
  const writes = [
    { file: rootPath, content: `${JSON.stringify(root, null, 2)}\n` },
    ...platforms.map(({ file, pkg }) => ({
      file,
      content: `${JSON.stringify(pkg, null, 2)}\n`,
    })),
  ];
  writeManifests(writes);
  return { version, files: writes.map((write) => write.file) };
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(`${USAGE}\n`);
      return;
    }
    if (options.version === undefined) {
      throw new Error(`version is required. ${USAGE}`);
    }
    const result = syncVersion(options.version);
    process.stdout.write(`Synced ${result.files.length} package manifests to ${result.version}\n`);
  } catch (error) {
    process.stderr.write(`sync-version: ${error.message}\n`);
    process.exitCode = 1;
  }
}

function isMainModule() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isMainModule()) {
  main();
}
