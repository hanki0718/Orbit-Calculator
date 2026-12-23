'use strict';

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'dist', 'renderer');

async function main() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'renderer', 'app.js')],
    outfile: path.join(OUT_DIR, 'app.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome120'],
    minify: false,
    sourcemap: false,
    logLevel: 'info',
    loader: {
      '.woff2': 'file',
      '.woff': 'file',
      '.ttf': 'file',
    },
    assetNames: 'fonts/[name]-[hash]',
  });

  fs.copyFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), path.join(OUT_DIR, 'index.html'));

  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(path.relative(OUT_DIR, full).replace(/\\/g, '/'));
    }
  };
  walk(OUT_DIR);
  console.log(`Renderer built: ${files.length} files in dist/renderer`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
