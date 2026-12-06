import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
await build({ entryPoints: ['widget/widget.ts'], outfile: 'dist/widget.js', bundle: true, minify: true, format: 'iife', target: 'es2019', legalComments: 'none' });
await build({ entryPoints: ['src/index.ts'], outfile: 'dist/worker.js', bundle: true, minify: false, format: 'esm', target: 'es2022', platform: 'neutral', loader: { '.js': 'text' }, external: ['cloudflare:*'] });
await build({ entryPoints: ['src/config.ts'], outfile: 'dist/config.mjs', bundle: true, format: 'esm', platform: 'node', target: 'node18' });
console.log('built dist/widget.js and dist/worker.js');
