// Builds the offline demo into dist/: the web app's files, plus a service worker that contains
// the whole server (see src/sw.js). `node build.mjs`, then copy dist/ into the phone app (app/).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLATFORM = path.resolve(HERE, '..');
const PUBLIC = path.join(PLATFORM, 'public');
const DIST = path.join(HERE, 'dist');
const require = createRequire(import.meta.url);
const shim = n => path.join(HERE, 'shims', n);

fs.rmSync(DIST, { recursive: true, force: true });
fs.cpSync(PUBLIC, DIST, { recursive: true, filter: src => path.relative(PUBLIC, src) !== 'sw.js' });
fs.mkdirSync(path.join(DIST, 'demo'), { recursive: true });
fs.copyFileSync(path.join(HERE, 'src', 'boot.js'), path.join(DIST, 'demo', 'boot.js'));
fs.copyFileSync(path.join(HERE, 'src', 'demo.css'), path.join(DIST, 'demo', 'demo.css'));

// Every page loads the demo starter first; it then loads the page's own script.
for (const f of fs.readdirSync(DIST).filter(f => f.endsWith('.html'))) {
  const file = path.join(DIST, f);
  let t = fs.readFileSync(file, 'utf8');
  t = t.replace(/<script type="module" src="([^"]+)"><\/script>/g, '<script src="/demo/boot.js" data-entry="$1"></script>');
  t = t.replace('</head>', '  <link rel="stylesheet" href="/demo/demo.css">\n</head>');
  t = t.replace(/<title>[^<]*<\/title>/, m => m.replace(/<title>/, '<title>Demo · '));
  fs.writeFileSync(file, t);
}

const list = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? list(path.join(dir, d.name)) : [path.join(dir, d.name)]);
const ASSETS = list(DIST).map(f => '/' + path.relative(DIST, f).split(path.sep).join('/')).sort();
const VERSION = Date.now().toString(36);

const NODE = { fs: 'fs.js', crypto: 'crypto.js', http: 'http.js', url: 'url.js', stream: 'stream.js', 'stream/promises': 'stream.js', zlib: 'zlib.js', sqlite: 'sqlite.js', buffer: 'buffer.js' };
const plugin = {
  name: 'offline-demo',
  setup(b) {
    b.onResolve({ filter: /^(node:)?(fs|crypto|http|url|stream|stream\/promises|zlib|sqlite|buffer|path)$/ }, a => {
      const n = a.path.replace(/^node:/, '');
      if (n === 'buffer' && a.importer.startsWith(path.join(HERE, 'shims'))) return undefined; // the real package
      if (n === 'path') return { path: require.resolve('path-browserify') };
      return { path: shim(NODE[n]) };
    });
    b.onResolve({ filter: /^nodemailer$/ }, () => ({ path: shim('nodemailer.js') }));
    b.onResolve({ filter: /^@anthropic-ai\/sdk/ }, () => ({ path: shim('anthropic.js') }));
    b.onResolve({ filter: /^@sqlite\.org\/sqlite-wasm\/sqlite3\.wasm$/ }, () => ({ path: path.join(HERE, 'node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm') }));
    b.onResolve({ filter: /^demo:assets$/ }, () => ({ path: 'assets', namespace: 'demo' }));
    b.onLoad({ filter: /.*/, namespace: 'demo' }, () => ({ contents: `export const ASSETS = ${JSON.stringify(ASSETS)}; export const VERSION = ${JSON.stringify(VERSION)};`, loader: 'js' }));
    // The seed script runs top to bottom when started from the command line; here it's a function.
    b.onLoad({ filter: /server[\\/]seed\.js$/ }, a => {
      const src = fs.readFileSync(a.path, 'utf8');
      const lines = src.split('\n');
      const last = lines.reduce((n, l, i) => (/^import .* from '.*';$/.test(l) ? i : n), -1);
      const body = lines.slice(last + 1).join('\n').replace(/process\.exit\(1\);/, 'return;');
      return { contents: `${lines.slice(0, last + 1).join('\n')}\nexport async function runSeed() {\n${body}\n}\n`, loader: 'js' };
    });
  },
};

const r = await esbuild.build({
  entryPoints: [path.join(HERE, 'src', 'sw.js')],
  outfile: path.join(DIST, 'sw.js'),
  bundle: true, format: 'iife', platform: 'browser', target: 'es2022',
  minify: true, legalComments: 'none', metafile: true,
  inject: [shim('globals.js')],
  define: { 'import.meta.url': '"file:///app/server/server.js"', global: 'globalThis' },
  loader: { '.wasm': 'binary' },
  plugins: [plugin],
  logLevel: 'warning',
});
const kb = f => Math.round(fs.statSync(f).size / 1024);
console.log(`Offline demo built: dist/ (${ASSETS.length + 1} files, service worker ${kb(path.join(DIST, 'sw.js'))} KB, version ${VERSION})`);
void r;
