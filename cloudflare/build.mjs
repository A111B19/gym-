// Builds the Cloudflare Worker:
//   1. embeds everything in /public into cloudflare/assets.generated.js (minified)
//   2. bundles cloudflare/worker.js into dist/worker.js (one file, ready to upload)
// Run:  npm run build:cf
import { build, transform } from 'esbuild';
import { readdir, readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { join, extname, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const pub = join(root, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}

const assets = {};
for await (const file of walk(pub)) {
  const ext = extname(file);
  const type = TYPES[ext];
  if (!type) continue;
  const key = '/' + relative(pub, file).split(sep).join('/');
  if (ext === '.png') { assets[key] = { type, b64: (await readFile(file)).toString('base64') }; continue; }
  let text = await readFile(file, 'utf8');
  if (ext === '.js') text = (await transform(text, { minify: true, target: 'es2020', charset: 'utf8' })).code;
  if (ext === '.css') text = (await transform(text, { minify: true, loader: 'css', charset: 'utf8' })).code;
  assets[key] = { type, text };
}
await writeFile(join(root, 'cloudflare', 'assets.generated.js'), `export const ASSETS = ${JSON.stringify(assets)};\n`);

// The same minified files go to dist/public, which Cloudflare serves directly as static assets (see wrangler.jsonc),
// together with public/_headers (security headers for those files).
const out = join(root, 'dist', 'public');
for (const [key, a] of Object.entries(assets)) {
  const file = join(out, ...key.split('/'));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, a.text !== undefined ? a.text : Buffer.from(a.b64, 'base64'));
}
await copyFile(join(pub, '_headers'), join(out, '_headers'));

await mkdir(join(root, 'dist'), { recursive: true });
await build({
  entryPoints: [join(root, 'cloudflare', 'worker.js')],
  bundle: true, format: 'esm', minify: true, target: 'es2022', platform: 'neutral', outfile: join(root, 'dist', 'worker.js'),
  legalComments: 'none', charset: 'utf8',
});
console.log(`Built dist/worker.js with ${Object.keys(assets).length} embedded files`);
