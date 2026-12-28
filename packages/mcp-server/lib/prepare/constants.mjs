import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_PACKAGE_NAME = '@navop/mcp-server';
export const PLATFORM_PACKAGE_PREFIX = '@navop/mcp-server-';
export const EXPECTED_LICENSE = 'Apache-2.0 AND LicenseRef-Navop';
export const REPOSITORY_URL = 'git+https://github.com/feigeCode/navop-mcp.git';
export const REPOSITORY_DIRECTORY = 'packages/mcp-server';
export const LICENSE_SOURCE_DIR = '.';
export const LICENSE_FILES = ['LICENSE-APACHE', 'NAVOP_LICENSE'];
export const LAUNCHER_PATH = path.join('dist', 'navop-mcp-server.js');
export const REQUIRED_ROOT_FILES = ['dist', 'README.md', ...LICENSE_FILES];
export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const PLATFORMS = {
  'darwin-arm64': { os: 'darwin', cpu: 'arm64', binary: 'navop-server' },
  'darwin-x64': { os: 'darwin', cpu: 'x64', binary: 'navop-server' },
  'linux-arm64': { os: 'linux', cpu: 'arm64', binary: 'navop-server' },
  'linux-x64': { os: 'linux', cpu: 'x64', binary: 'navop-server' },
  'win32-x64': { os: 'win32', cpu: 'x64', binary: 'navop-server.exe' },
  // The directory/package suffix is x86, but Node and npm use cpu "ia32".
  'win32-x86': { os: 'win32', cpu: 'ia32', binary: 'navop-server.exe' },
};

export const USAGE = `Usage:
  node prepare.mjs --platform root --output DIR --server-root DIR
  node prepare.mjs --platform <platform> --binary FILE --output DIR --server-root DIR

Platforms: root, ${Object.keys(PLATFORMS).join(', ')}`;
