// Bundles the Lambda handler (plus shared core) into dist/lambda/index.mjs for SAM.
// The AWS SDK v3 is provided by the nodejs22.x runtime, so it is left external.
import { build } from 'esbuild';
import { mkdir, writeFile, stat } from 'node:fs/promises';

await mkdir('dist/lambda', { recursive: true });
await build({
  entryPoints: ['lambda/handler.ts'],
  outfile: 'dist/lambda/index.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  minify: false,
  external: ['@aws-sdk/*'],
  logLevel: 'warning',
});
await writeFile('dist/lambda/package.json', JSON.stringify({ type: 'module' }) + '\n');
const { size } = await stat('dist/lambda/index.mjs');
console.log(`Lambda bundle: dist/lambda/index.mjs (${(size / 1024).toFixed(1)} KiB)`);
