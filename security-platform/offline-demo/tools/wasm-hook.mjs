// node --import ./tools/wasm-hook.mjs --test ../test/*.test.js
import { registerHooks } from 'node:module';
const target = new URL('./sqlite-node.mjs', import.meta.url).href;
registerHooks({
  resolve(spec, ctx, next) { return spec === 'node:sqlite' ? { url: target, shortCircuit: true } : next(spec, ctx); },
});
