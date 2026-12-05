// Injected into every module of the bundle: Node's Buffer and process.
import { Buffer } from './buffer.js';
export { Buffer };
export const process = globalThis.process || {
  env: {
    DATA_DIR: '/data', NODE_ENV: 'production', OFFLINE_DEMO: '1',
    // Emails and texts "send" without leaving the phone, so the message log shows them as sent.
    SMTP_HOST: 'json', MAIL_FROM: 'office@demo.local',
    TWILIO_ACCOUNT_SID: 'ACdemo', TWILIO_AUTH_TOKEN: 'demo', TWILIO_FROM: '+19375550100', TWILIO_API_BASE: 'https://sms.demo.invalid',
  },
  argv: [], platform: 'browser', version: 'v22.0.0', versions: { node: '22.0.0' },
  cwd: () => '/app', exit: () => {}, on: () => {}, once: () => {}, off: () => {}, emitWarning: () => {},
  nextTick: (fn, ...a) => queueMicrotask(() => fn(...a)), hrtime: Object.assign(() => [0, 0], { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }),
  memoryUsage: () => ({ rss: 0, heapUsed: 0 }), uptime: () => performance.now() / 1000,
};
export const setImmediate = globalThis.setImmediate || ((fn, ...a) => setTimeout(fn, 0, ...a));
export const clearImmediate = globalThis.clearImmediate || (id => clearTimeout(id));
