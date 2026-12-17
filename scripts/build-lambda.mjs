// Bundles the Lambda handler (plus shared core) into dist/lambda/index.mjs for SAM.
// The AWS SDK v3 is provided by the nodejs22.x runtime, so it is left external.
import { build } from 'esbuild';
import { mkdir, writeFile, stat } from 'node:fs/promises';

const targets = [
  ['lambda/handler.ts', 'dist/lambda'],
  ['lambda/refresh-handler.ts', 'dist/lambda-refresh'],
];
for (const [entry, dir] of targets) {
await mkdir(dir, { recursive: true });
await build({
  entryPoints: [entry],
  outfile: `${dir}/index.mjs`,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  minify: false,
  external: ['@aws-sdk/*'],
  logLevel: 'warning',
});
await writeFile(`${dir}/package.json`, JSON.stringify({ type: 'module' }) + '\n');
const { size } = await stat(`${dir}/index.mjs`);
console.log(`Lambda bundle: ${dir}/index.mjs (${(size / 1024).toFixed(1)} KiB)`);
}
