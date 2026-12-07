// Builds the Windows demo: dist/Covenant-Demo.exe, one file with Node.js, the server, the web app
// and the demo company. Works on Windows, macOS or Linux (it downloads the matching Windows
// node.exe once and checks it against nodejs.org's published checksum).
//
//   node build.mjs            → dist/Covenant-Demo.exe
//   node build.mjs --native   → also dist/covenant-demo (for this computer, to try it out)
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as ResEdit from 'resedit';
import { seedAsFunction } from '../offline-demo/tools/seed-plugin.mjs';

const require = createRequire(import.meta.url);
const { inject } = require('postject');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLATFORM = path.resolve(HERE, '..');
const BUILD = path.join(HERE, 'build');
const DIST = path.join(HERE, 'dist');
const CACHE = path.join(HERE, 'cache');
const NODE_VERSION = process.version; // the .exe must use the same Node version that makes the blob
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const pkg = JSON.parse(fs.readFileSync(path.join(PLATFORM, 'package.json'), 'utf8'));
const VERSION = `${pkg.version}-${Date.now().toString(36)}`;

fs.rmSync(BUILD, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.mkdirSync(CACHE, { recursive: true });

// 1. The web app's files, with the demo sign-in list on each page.
const PUB = path.join(BUILD, 'app', 'public');
fs.cpSync(path.join(PLATFORM, 'public'), PUB, { recursive: true });
fs.mkdirSync(path.join(PUB, 'demo'), { recursive: true });
for (const f of ['boot.js', 'demo.css']) fs.copyFileSync(path.join(PLATFORM, 'offline-demo', 'src', f), path.join(PUB, 'demo', f));
for (const f of fs.readdirSync(PUB).filter(f => f.endsWith('.html'))) {
  const file = path.join(PUB, f);
  let t = fs.readFileSync(file, 'utf8');
  t = t.replace(/<script type="module" src="([^"]+)"><\/script>/g, '<script src="/demo/boot.js" data-mode="server" data-entry="$1"></script>');
  t = t.replace('</head>', '  <link rel="stylesheet" href="/demo/demo.css">\n</head>');
  fs.writeFileSync(file, t);
}
const list = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? list(path.join(dir, d.name)) : [path.join(dir, d.name)]);
const FILES = list(PUB).map(f => path.relative(path.join(BUILD, 'app'), f).split(path.sep).join('/')).sort();

// 2. The server + launcher as one script.
const prelude = fs.readFileSync(path.join(HERE, 'src', 'prelude.cjs'), 'utf8');
await esbuild.build({
  entryPoints: [path.join(HERE, 'src', 'main.js')],
  outfile: path.join(BUILD, 'covenant-demo.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node22',
  banner: { js: `(() => {\n${prelude}\n})();` },
  define: { 'import.meta.url': 'globalThis.__covenantMetaUrl' },
  plugins: [seedAsFunction],
  minify: true, legalComments: 'none', logLevel: 'warning',
});

// 3. Node's single-executable blob: the script plus the web app's files.
fs.writeFileSync(path.join(BUILD, 'version.txt'), VERSION);
fs.writeFileSync(path.join(BUILD, 'files.json'), JSON.stringify(FILES));
const assets = { 'version.txt': path.join(BUILD, 'version.txt'), 'files.json': path.join(BUILD, 'files.json') };
for (const f of FILES) assets[f] = path.join(BUILD, 'app', ...f.split('/'));
const seaConfig = path.join(BUILD, 'sea-config.json');
fs.writeFileSync(seaConfig, JSON.stringify({
  main: path.join(BUILD, 'covenant-demo.cjs'), output: path.join(BUILD, 'sea-prep.blob'),
  disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, assets,
}, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', seaConfig], { stdio: 'inherit' });
const blob = fs.readFileSync(path.join(BUILD, 'sea-prep.blob'));

// 4. Windows node.exe (downloaded once, checksum verified).
async function windowsNode() {
  const file = path.join(CACHE, `node-${NODE_VERSION}-win-x64.exe`);
  const base = `https://nodejs.org/dist/${NODE_VERSION}`;
  const sums = await (await fetch(`${base}/SHASUMS256.txt`)).text().catch(() => '');
  const want = sums.split('\n').find(l => l.endsWith(' win-x64/node.exe'))?.split(/\s+/)[0];
  const ok = f => fs.existsSync(f) && (!want || crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === want);
  if (!ok(file)) {
    console.log(`Downloading Node.js ${NODE_VERSION} for Windows…`);
    const res = await fetch(`${base}/win-x64/node.exe`);
    if (!res.ok) throw new Error(`Couldn't download node.exe (${res.status})`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    if (!want) throw new Error('Couldn’t get the checksum list from nodejs.org');
    if (!ok(file)) throw new Error('node.exe failed the checksum check');
  }
  return fs.readFileSync(file);
}

// 5. Name, icon and version details (what Windows shows in Explorer and Task Manager).
function brandExe(data) {
  const exe = ResEdit.NtExecutable.from(data, { ignoreCert: true }); // Node's signature no longer applies once it's changed
  const res = ResEdit.NtExecutableResource.from(exe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(HERE, 'covenant.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const g = groups[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g ? g.id : 1, g ? g.lang : 1033, ico.icons.map(i => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [major, minor, patch] = pkg.version.split('.').map(Number);
  for (const lang of vi.getAllLanguagesForStringValues()) {
    vi.setStringValues(lang, {
      ProductName: 'Covenant Systems Demo', FileDescription: 'Covenant Systems Demo', CompanyName: 'Covenant Systems',
      InternalName: 'Covenant-Demo', OriginalFilename: 'Covenant-Demo.exe', LegalCopyright: 'Covenant Systems. Includes Node.js (MIT licence).',
      ProductVersion: pkg.version, FileVersion: pkg.version,
    });
    vi.setFileVersion(major, minor, patch, 0, lang.lang);
    vi.setProductVersion(major, minor, patch, 0, lang.lang);
  }
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  return Buffer.from(exe.generate());
}

// The app goes in first; the icon and details after (the other order upsets postject's PE reader).
const exePath = path.join(DIST, 'Covenant-Demo.exe');
fs.writeFileSync(exePath, await windowsNode());
await inject(exePath, 'NODE_SEA_BLOB', blob, { sentinelFuse: FUSE });
fs.writeFileSync(exePath, brandExe(fs.readFileSync(exePath)));

if (process.argv.includes('--native')) {
  const native = path.join(DIST, process.platform === 'win32' ? 'covenant-demo-native.exe' : 'covenant-demo');
  fs.copyFileSync(process.execPath, native);
  await inject(native, 'NODE_SEA_BLOB', blob, { sentinelFuse: FUSE, ...(process.platform === 'darwin' ? { machoSegmentName: 'NODE_SEA' } : {}) });
  fs.chmodSync(native, 0o755);
  console.log(`Also built ${path.relative(HERE, native)} for this computer.`);
}
const mb = f => (fs.statSync(f).size / 1048576).toFixed(0);
console.log(`Built dist/Covenant-Demo.exe (${mb(exePath)} MB, Node ${NODE_VERSION}, ${FILES.length} app files, version ${VERSION})`);
