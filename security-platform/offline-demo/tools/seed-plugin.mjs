// esbuild plugin shared by the offline (Android) and desktop (Windows) demo builds.
// server/seed.js runs top to bottom when started from the command line; in the demo apps it
// becomes `runSeed(db)`, which fills the given database (or opens the usual one).
import fs from 'node:fs';

export const seedAsFunction = {
  name: 'seed-as-function',
  setup(b) {
    b.onLoad({ filter: /server[\\/]seed\.js$/ }, a => {
      const lines = fs.readFileSync(a.path, 'utf8').split('\n');
      const last = lines.reduce((n, l, i) => (/^import .* from '.*';$/.test(l) ? i : n), -1);
      let body = lines.slice(last + 1).join('\n');
      if (!/^const db = openDb\(\);$/m.test(body)) throw new Error('seed.js: expected "const db = openDb();"');
      body = body.replace(/^const db = openDb\(\);$/m, 'const db = __seedDb || openDb();').replace(/process\.exit\(1\);/, 'return;');
      return { contents: `${lines.slice(0, last + 1).join('\n')}\nexport async function runSeed(__seedDb) {\n${body}\n}\n`, loader: 'js' };
    });
  },
};
