// Runs first, before any server code (added at the top of the bundle). Decides where the demo
// keeps its files, unpacks the web app from the .exe, and sets the demo-only settings.
/* eslint-disable no-var */
var __fs = require('node:fs'), __path = require('node:path'), __os = require('node:os'), __url = require('node:url');
var __sea = null;
try { __sea = require('node:sea'); if (!__sea.isSea()) __sea = null; } catch { __sea = null; }

// %LOCALAPPDATA%\Covenant Systems Demo  (data\ = the demo company, app\ = the web app's files)
var __home = process.env.COVENANT_DEMO_HOME || __path.join(process.env.LOCALAPPDATA || __path.join(__os.homedir(), '.local', 'share'), 'Covenant Systems Demo');
var __app = __sea ? __path.join(__home, 'app') : __path.join(__dirname, 'app');
globalThis.__covenantDemo = { home: __home, app: __app, sea: !!__sea };
// The server finds its web files next to itself (server/../public).
globalThis.__covenantMetaUrl = __url.pathToFileURL(__path.join(__app, 'server', 'server.js')).href;
process.env.DATA_DIR = process.env.DATA_DIR || __path.join(__home, 'data');

// Emails and texts "send" without leaving the computer: they show as sent in the message log.
for (const [k, v] of Object.entries({
  SMTP_HOST: 'json', MAIL_FROM: 'office@demo.local',
  TWILIO_ACCOUNT_SID: 'ACdemo', TWILIO_AUTH_TOKEN: 'demo', TWILIO_FROM: '+19375550100', TWILIO_API_BASE: 'https://sms.demo.invalid',
})) if (!process.env[k]) process.env[k] = v;
var __realFetch = globalThis.fetch;
var __smsN = 0;
globalThis.fetch = function (input, init) {
  var u = String((input && input.url) || input);
  if (u.indexOf('https://sms.demo.invalid/') === 0) {
    var ok = /Messages\.json$/.test(u);
    return Promise.resolve(new Response(ok ? JSON.stringify({ sid: 'SMdemo' + Date.now() + (__smsN++), status: 'queued' }) : '{}', { status: ok ? 201 : 404, headers: { 'Content-Type': 'application/json' } }));
  }
  return __realFetch(input, init);
};

// node:sqlite is marked experimental in Node 22; the warning would only confuse people.
var __emitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  var type = typeof rest[0] === 'string' ? rest[0] : rest[0] && rest[0].type;
  if (type === 'ExperimentalWarning' || (w && w.name === 'ExperimentalWarning')) return;
  return __emitWarning.call(process, w, ...rest);
};

// Unpack the web app the first time this version runs.
if (__sea) {
  var __version = __sea.getAsset('version.txt', 'utf8');
  var __stamp = __path.join(__app, '.version');
  var __have = null;
  try { __have = __fs.readFileSync(__stamp, 'utf8'); } catch { /* first run */ }
  if (__have !== __version) {
    __fs.rmSync(__path.join(__app, 'public'), { recursive: true, force: true });
    for (var __f of JSON.parse(__sea.getAsset('files.json', 'utf8'))) {
      var __to = __path.join(__app, ...__f.split('/'));
      __fs.mkdirSync(__path.dirname(__to), { recursive: true });
      __fs.writeFileSync(__to, Buffer.from(__sea.getAsset(__f)));
    }
    __fs.mkdirSync(__path.join(__app, 'server'), { recursive: true });
    __fs.writeFileSync(__stamp, __version);
  }
}
