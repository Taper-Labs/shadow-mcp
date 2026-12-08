// Builds shadow-mcp.mcpb, the one-file bundle Claude Desktop installs.
// Run `npm run pack:mcpb`, which builds dist/index.js first.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const stage = `${root}build/mcpb`;
const output = `${root}shadow-mcp.mcpb`;

const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const manifest = JSON.parse(readFileSync(`${root}manifest.json`, 'utf8'));
if (manifest.version !== version) {
  throw new Error(`manifest.json is ${manifest.version} but package.json is ${version}; make them match.`);
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(`${stage}/server`, { recursive: true });
writeFileSync(`${stage}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
cpSync(`${root}dist/index.js`, `${stage}/server/index.js`);
cpSync(`${root}assets/icon.png`, `${stage}/icon.png`);
cpSync(`${root}LICENSE`, `${stage}/LICENSE`);

rmSync(output, { force: true });
// Runs the mcpb CLI with this Node: `node_modules/.bin/mcpb` is a shell script
// that Windows cannot start directly (its `.cmd` twin needs a shell).
const mcpbPackage = JSON.parse(readFileSync(`${root}node_modules/@anthropic-ai/mcpb/package.json`, 'utf8'));
const mcpbCli = `${root}node_modules/@anthropic-ai/mcpb/${typeof mcpbPackage.bin === 'string' ? mcpbPackage.bin : mcpbPackage.bin.mcpb}`;
execFileSync(process.execPath, [mcpbCli, 'pack', stage, output], { stdio: 'inherit' });
rmSync(`${root}build`, { recursive: true, force: true });
